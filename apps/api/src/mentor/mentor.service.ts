import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  CONVERSATION_TITLE_MAX,
  type Conversation,
  type ConversationsQuery,
  type CreateConversationRequest,
  type MentorProfile,
  type MentorUsage,
  type MessagePage,
  type MessagesQuery,
  type UpdateMentorProfileRequest,
} from '@luminai/contracts';
import {
  AiConversationContext,
  AiMessageStatus,
  AiUsageKind,
  type Prisma,
} from '@luminai/database';
import { AppError } from '../common/app-error.js';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { PrismaService } from '../database/prisma.service.js';
import { LearningService } from '../learning/learning.service.js';
import {
  conversationInclude,
  decodeCursor,
  DEFAULT_TITLE,
  encodeCursor,
  toConversation,
  toMessage,
  toProfile,
  type ConversationRow,
} from './mentor-views.js';

export const QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000;

export const conversationNotFound = () =>
  new AppError(ErrorCode.RESOURCE_NOT_FOUND, HttpStatus.NOT_FOUND, 'Conversation not found.');

/**
 * The learner's mentor profile and conversations. The learner always comes from
 * the session, and every query is scoped to them: someone else's conversation
 * is indistinguishable from one that doesn't exist (404). Staff roles get no
 * extra access here: mentor conversations are private (requirements §4).
 */
@Injectable()
export class MentorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly learning: LearningService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  // ---------- Profile ----------

  async profile(userId: string): Promise<MentorProfile> {
    const [row, count] = await Promise.all([
      this.db.aiMentor.findUnique({ where: { userId } }),
      this.db.aiConversation.count({ where: { userId } }),
    ]);
    return toProfile(row, count);
  }

  async updateProfile(userId: string, body: UpdateMentorProfileRequest): Promise<MentorProfile> {
    const data = {
      ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
      ...(body.learningStyle !== undefined ? { learningStyle: body.learningStyle } : {}),
    };
    const [row, count] = await Promise.all([
      this.db.aiMentor.upsert({ where: { userId }, create: { userId, ...data }, update: data }),
      this.db.aiConversation.count({ where: { userId } }),
    ]);
    return toProfile(row, count);
  }

  // ---------- Usage ----------

  async usage(userId: string, now = new Date()): Promise<MentorUsage> {
    return usageFrom(this.db, userId, this.config.MENTOR_DAILY_MESSAGE_LIMIT, now);
  }

  // ---------- Conversations ----------

  async create(userId: string, body: CreateConversationRequest): Promise<Conversation> {
    let contextType: AiConversationContext = AiConversationContext.GENERAL;
    let courseId: string | null = null;
    let lessonId: string | null = null;
    let lessonTitle: string | null = null;
    if (body.lessonId) {
      // Checks enrolment and module locks (403/404 otherwise).
      const lesson = await this.learning.lesson(userId, body.lessonId);
      contextType = AiConversationContext.LESSON;
      courseId = lesson.course.id;
      lessonId = lesson.id;
      lessonTitle = lesson.title;
    } else if (body.courseId) {
      const course = await this.learning.learnerCourse(userId, body.courseId);
      contextType = AiConversationContext.COURSE;
      courseId = course.id;
    }
    const row = await this.db.aiConversation.create({
      data: {
        userId,
        // A lesson conversation is named after the lesson; others take their first message.
        title:
          body.title ??
          (lessonTitle ? lessonTitle.slice(0, CONVERSATION_TITLE_MAX) : DEFAULT_TITLE),
        contextType,
        courseId,
        lessonId,
        lessonTitle,
      },
      include: conversationInclude,
    });
    return toConversation(row);
  }

  async list(userId: string, query: ConversationsQuery): Promise<Conversation[]> {
    const rows = await this.db.aiConversation.findMany({
      where: { userId, ...(query.lessonId ? { lessonId: query.lessonId } : {}) },
      include: conversationInclude,
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: query.limit,
    });
    return rows.map(toConversation);
  }

  /** The conversation, if the learner owns it; 404 otherwise. */
  async owned(userId: string, conversationId: string): Promise<ConversationRow> {
    const row = await this.db.aiConversation.findFirst({
      where: { id: conversationId, userId },
      include: conversationInclude,
    });
    if (!row) throw conversationNotFound();
    return row;
  }

  async get(userId: string, conversationId: string): Promise<Conversation> {
    const row = await this.owned(userId, conversationId);
    return toConversation(row);
  }

  async rename(userId: string, conversationId: string, title: string): Promise<Conversation> {
    const { count } = await this.db.aiConversation.updateMany({
      where: { id: conversationId, userId },
      data: { title },
    });
    if (!count) throw conversationNotFound();
    return this.get(userId, conversationId);
  }

  async remove(userId: string, conversationId: string): Promise<void> {
    // Messages cascade. Usage events stay (they hold no content), so deleting can't reset a quota.
    const { count } = await this.db.aiConversation.deleteMany({
      where: { id: conversationId, userId },
    });
    if (!count) throw conversationNotFound();
  }

  async removeAll(userId: string): Promise<void> {
    await this.db.aiConversation.deleteMany({ where: { userId } });
  }

  async messages(
    userId: string,
    conversationId: string,
    query: MessagesQuery,
  ): Promise<MessagePage> {
    await this.owned(userId, conversationId);
    const cursor = query.before ? decodeCursor(query.before) : null;
    if (query.before && !cursor) {
      throw new AppError(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.UNPROCESSABLE_ENTITY,
        'Invalid cursor.',
        [{ field: 'before', message: 'Invalid cursor.' }],
      );
    }
    const rows = await this.db.aiMessage.findMany({
      where: {
        conversationId,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const more = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    return {
      items: page.reverse().map(toMessage),
      nextCursor: more && page[0] ? encodeCursor(page[0]) : null,
    };
  }
}

/** Usage counts every mentor request except failed ones (failures are never charged). */
export async function usageFrom(
  db: Prisma.TransactionClient,
  userId: string,
  limit: number,
  now: Date,
): Promise<MentorUsage> {
  const since = new Date(now.getTime() - QUOTA_WINDOW_MS);
  const where = {
    userId,
    kind: AiUsageKind.MENTOR_MESSAGE,
    createdAt: { gt: since },
    status: { not: AiMessageStatus.FAILED },
  };
  const [used, oldest] = await Promise.all([
    db.aiUsageEvent.count({ where }),
    db.aiUsageEvent.findFirst({
      where,
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
  ]);
  return {
    limit,
    used,
    remaining: Math.max(limit - used, 0),
    resetsAt: oldest ? new Date(oldest.createdAt.getTime() + QUOTA_WINDOW_MS).toISOString() : null,
  };
}
