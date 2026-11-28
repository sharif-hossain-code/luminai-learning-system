import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  conversationsQuerySchema,
  createConversationRequestSchema,
  messagesQuerySchema,
  sendMessageRequestSchema,
  updateConversationRequestSchema,
  updateMentorProfileRequestSchema,
  type ConversationsQuery,
  type CreateConversationRequest,
  type MessagesQuery,
  type SendMessageRequest,
  type UpdateConversationRequest,
  type UpdateMentorProfileRequest,
} from '@luminai/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type AuthContext, CurrentAuth } from '../identity/auth-context.js';
import { byUser, RateLimit } from '../rate-limit/rate-limit.js';
import { MentorChatService, MentorQuotaError } from './mentor-chat.service.js';
import { MentorService } from './mentor.service.js';
import { writeEventStream } from './sse.js';

const uuid = { schema: z.uuid() };

/**
 * The learner's own AI mentor. Every route takes the learner from the session;
 * other learners' conversations are 404, and no role can read them.
 */
@Controller('mentor')
export class MentorController {
  constructor(
    private readonly mentor: MentorService,
    private readonly chat: MentorChatService,
  ) {}

  @Get('profile')
  async profile(@CurrentAuth() auth: AuthContext) {
    return { data: await this.mentor.profile(auth.userId) };
  }

  @Patch('profile')
  async updateProfile(
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: updateMentorProfileRequestSchema }) body: UpdateMentorProfileRequest,
  ) {
    return { data: await this.mentor.updateProfile(auth.userId, body) };
  }

  @Get('usage')
  async usage(@CurrentAuth() auth: AuthContext) {
    return { data: await this.mentor.usage(auth.userId) };
  }

  @Post('conversations')
  @RateLimit({ name: 'mentor-conversation:user', limit: 60, windowSeconds: 60 * 60, key: byUser })
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: createConversationRequestSchema }) body: CreateConversationRequest,
  ) {
    return { data: await this.mentor.create(auth.userId, body) };
  }

  @Get('conversations')
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query({ schema: conversationsQuerySchema }) query: ConversationsQuery,
  ) {
    return { data: await this.mentor.list(auth.userId, query) };
  }

  @Delete('conversations')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeAll(@CurrentAuth() auth: AuthContext) {
    await this.mentor.removeAll(auth.userId);
  }

  @Get('conversations/:conversationId')
  async get(@CurrentAuth() auth: AuthContext, @Param('conversationId', uuid) id: string) {
    return { data: await this.mentor.get(auth.userId, id) };
  }

  @Patch('conversations/:conversationId')
  async rename(
    @CurrentAuth() auth: AuthContext,
    @Param('conversationId', uuid) id: string,
    @Body({ schema: updateConversationRequestSchema }) body: UpdateConversationRequest,
  ) {
    return { data: await this.mentor.rename(auth.userId, id, body.title) };
  }

  @Delete('conversations/:conversationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentAuth() auth: AuthContext, @Param('conversationId', uuid) id: string) {
    await this.mentor.remove(auth.userId, id);
  }

  @Get('conversations/:conversationId/messages')
  async messages(
    @CurrentAuth() auth: AuthContext,
    @Param('conversationId', uuid) id: string,
    @Query({ schema: messagesQuerySchema }) query: MessagesQuery,
  ) {
    return { data: await this.mentor.messages(auth.userId, id, query) };
  }

  /**
   * Streams the reply as Server-Sent Events. Every check runs before the stream
   * opens, so problems are ordinary JSON errors (404, 403, 409, 422, 429).
   */
  @Post('conversations/:conversationId/messages')
  @RateLimit({ name: 'mentor-message:user', limit: 20, windowSeconds: 60, key: byUser })
  async send(
    @CurrentAuth() auth: AuthContext,
    @Param('conversationId', uuid) id: string,
    @Body({ schema: sendMessageRequestSchema }) body: SendMessageRequest,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    let turn;
    try {
      turn = await this.chat.prepare(auth.userId, id, body);
    } catch (error) {
      if (error instanceof MentorQuotaError) {
        void reply.header('retry-after', String(error.retryAfterSeconds));
      }
      throw error;
    }
    await writeEventStream(request, reply, (signal) => this.chat.run(turn, signal));
  }
}
