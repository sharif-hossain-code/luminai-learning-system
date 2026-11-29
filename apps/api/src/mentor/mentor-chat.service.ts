import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  citedRefs,
  ErrorCode,
  MentorErrorCode,
  sourceLabel,
  type MessageSource,
  preferencesSchema,
  type MentorStreamEvent,
  type SendMessageRequest,
} from '@luminai/contracts';
import {
  AiConversationContext,
  AiMessageRole,
  AiMessageStatus,
  AiUsageKind,
  Prisma,
} from '@luminai/database';
import { AI_PROVIDER, AiProviderError, type AiProvider, type ChatTurn } from '../ai/ai-provider.js';
import { aiSetupHint } from '../ai/setup-hint.js';
import { AppError } from '../common/app-error.js';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { PrismaService } from '../database/prisma.service.js';
import { LearningService } from '../learning/learning.service.js';
import { RetrievalService } from '../rag/retrieval.service.js';
import { MentorService, QUOTA_WINDOW_MS, usageFrom } from './mentor.service.js';
import {
  DEFAULT_TITLE,
  titleFrom,
  toMessage,
  type ConversationRow,
  type MessageRow,
} from './mentor-views.js';
import {
  boundHistory,
  buildSystemPrompt,
  type LearnerFacts,
  type PromptContext,
  type PromptRetrieval,
} from './prompt.js';

/** Thrown when the rolling 24-hour allowance is used; the controller adds Retry-After. */
export class MentorQuotaError extends AppError {
  constructor(
    readonly retryAfterSeconds: number,
    limit: number,
  ) {
    super(
      ErrorCode.MENTOR_QUOTA_EXCEEDED,
      HttpStatus.TOO_MANY_REQUESTS,
      `You've used today's ${limit} mentor messages. You can send more later.`,
    );
  }
}

const inProgress = () =>
  new AppError(
    ErrorCode.MESSAGE_IN_PROGRESS,
    HttpStatus.CONFLICT,
    'The mentor is still answering in this conversation. Wait for it to finish or stop it first.',
  );

const FAILURE_MESSAGES: Record<string, string> = {
  [MentorErrorCode.AI_UNAVAILABLE]:
    "The mentor couldn't answer just now. Nothing was charged to your daily allowance.",
  [MentorErrorCode.AI_TIMEOUT]:
    'The mentor took too long to answer. Nothing was charged to your daily allowance.',
};

/** A prepared turn: everything is checked and stored; the reply can be generated. */
export interface PreparedTurn {
  userId: string;
  conversation: ConversationRow;
  userMessage: MessageRow;
  /** The stored reply to replay, when the same request already finished. */
  replay: MessageRow | null;
  /** The reply placeholder (STREAMING) and its usage event, when generating. */
  assistant: MessageRow | null;
  usageEventId: string | null;
  system: string;
  history: ChatTurn[];
  /** Course sources offered to the model, numbered as cited (Phase 7). */
  sources: MessageSource[];
  /** True when course retrieval searched something (so "nothing relevant" means something). */
  searched: boolean;
  /** Lesson conversations always have their lesson as source 1. */
  hasLessonSource: boolean;
}

/**
 * Sending a mentor message and streaming the reply (requirements §6.3, §6.7).
 *
 * `prepare` does every check before any byte is streamed (ownership, context
 * access, idempotency, one reply at a time, quota) and stores the learner's
 * message, a STREAMING reply placeholder and a usage event in one transaction.
 * `run` then streams the provider's reply and records how it ended. A failed or
 * stopped reply keeps what arrived, marked FAILED or CANCELLED, never COMPLETED.
 */
@Injectable()
export class MentorChatService {
  private readonly logger = new Logger(MentorChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mentor: MentorService,
    private readonly learning: LearningService,
    private readonly retrieval: RetrievalService,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** Replies still STREAMING after this long were orphaned (e.g. a restart) and count as failed. */
  private get staleAfterMs() {
    return this.config.MENTOR_TIMEOUT_MS + 60_000;
  }

  async prepare(
    userId: string,
    conversationId: string,
    body: SendMessageRequest,
    now = new Date(),
  ): Promise<PreparedTurn> {
    const conversation = await this.mentor.owned(userId, conversationId);
    // Checked on every message: access can be lost after the conversation started.
    const context = await this.loadContext(userId, conversation);
    await this.expireStale(conversationId, now);

    const stored = await this.storeTurn(userId, conversation, body, now);
    if (stored.replay) {
      return {
        userId,
        conversation,
        ...stored,
        system: '',
        history: [],
        sources: [],
        searched: false,
        hasLessonSource: false,
      };
    }

    const sourced = await this.retrieve(userId, conversation, context, body.content);
    const [system, history] = await Promise.all([
      this.systemPrompt(userId, context, sourced),
      this.history(conversationId, stored.userMessage),
    ]);
    return { userId, conversation, ...stored, system, history, ...sourced.turn };
  }

  /**
   * Course passages for this message, from courses the learner can open now
   * (re-checked on every message). Course and lesson conversations search their
   * course; general ones search every course the learner is enrolled in.
   */
  private async retrieve(
    userId: string,
    conversation: ConversationRow,
    context: PromptContext,
    question: string,
  ): Promise<{
    turn: Pick<PreparedTurn, 'sources' | 'searched' | 'hasLessonSource'>;
    retrieval: PromptRetrieval;
    lessonRef: number | null;
  }> {
    const sources: MessageSource[] = [];
    const prompt: PromptRetrieval['passages'] = [];
    let lessonRef: number | null = null;
    if (context.type === 'LESSON') {
      const { lesson } = context;
      lessonRef = 1;
      sources.push({
        ref: 1,
        courseId: lesson.course.id,
        courseSlug: lesson.course.slug,
        courseTitle: lesson.course.title,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        moduleNumber: lesson.module.number,
        lessonNumber: lesson.lessonNumber,
        section: null,
        cited: false,
      });
    }
    let searched = false;
    try {
      const result = await this.retrieval.search(userId, question, {
        ...(context.type !== 'GENERAL' && conversation.courseId
          ? { courseId: conversation.courseId }
          : {}),
        ...(context.type === 'LESSON' ? { excludeLessonId: context.lesson.id } : {}),
      });
      searched = result.searched;
      for (const passage of result.passages) {
        const source: MessageSource = {
          ref: sources.length + 1,
          courseId: passage.courseId,
          courseSlug: passage.courseSlug,
          courseTitle: passage.courseTitle,
          lessonId: passage.lessonId,
          lessonTitle: passage.lessonTitle,
          moduleNumber: passage.moduleNumber,
          lessonNumber: passage.lessonNumber,
          section: passage.section,
          cited: false,
        };
        sources.push(source);
        prompt.push({
          ref: source.ref,
          label: sourceLabel(source),
          courseTitle: passage.courseTitle,
          section: passage.section,
          text: passage.content,
        });
      }
    } catch (error) {
      // Retrieval never blocks a reply: the mentor answers without passages.
      this.logger.warn(
        { conversationId: conversation.id },
        `Course retrieval failed: ${error instanceof Error ? error.name : 'error'}`,
      );
    }
    return {
      turn: { sources, searched, hasLessonSource: lessonRef !== null },
      retrieval: { searched, passages: prompt },
      lessonRef,
    };
  }

  /** Marks the sources the reply cites, and whether course material backed it. */
  private citations(turn: PreparedTurn, text: string) {
    const cited = new Set(
      citedRefs(
        text,
        turn.sources.map((source) => source.ref),
      ),
    );
    const sources = turn.sources.map((source) => ({ ...source, cited: cited.has(source.ref) }));
    const grounded = cited.size
      ? true
      : turn.searched && !turn.hasLessonSource && turn.sources.length === 0
        ? false
        : null;
    return { sources: sources as unknown as Prisma.InputJsonValue, grounded };
  }

  private async storeTurn(
    userId: string,
    conversation: ConversationRow,
    body: SendMessageRequest,
    now: Date,
  ): Promise<Pick<PreparedTurn, 'userMessage' | 'replay' | 'assistant' | 'usageEventId'>> {
    const limit = this.config.MENTOR_DAILY_MESSAGE_LIMIT;
    try {
      return await this.db.$transaction(async (tx) => {
        // One learner at a time through the quota check, so parallel requests can't overspend it.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`mentor:${userId}`}, 0))`;

        let userMessage = await tx.aiMessage.findUnique({
          where: {
            conversationId_clientRequestId: {
              conversationId: conversation.id,
              clientRequestId: body.requestId,
            },
          },
        });
        if (userMessage) {
          if (userMessage.content !== body.content) {
            throw new AppError(
              ErrorCode.CONFLICT,
              HttpStatus.CONFLICT,
              'This request id was already used for a different message.',
            );
          }
          const reply = await tx.aiMessage.findFirst({
            where: { replyToId: userMessage.id },
            orderBy: { createdAt: 'desc' },
          });
          if (reply?.status === AiMessageStatus.COMPLETED) {
            return { userMessage, replay: reply, assistant: null, usageEventId: null };
          }
          if (reply?.status === AiMessageStatus.STREAMING) throw inProgress();
          // A failed or stopped reply: generate it again in its place.
          await tx.aiMessage.deleteMany({ where: { replyToId: userMessage.id } });
        }

        const busy = await tx.aiMessage.findFirst({
          where: { conversationId: conversation.id, status: AiMessageStatus.STREAMING },
          select: { id: true },
        });
        if (busy) throw inProgress();

        const usage = await usageFrom(tx, userId, limit, now);
        if (usage.remaining <= 0) {
          const resetsAt = usage.resetsAt
            ? new Date(usage.resetsAt).getTime()
            : now.getTime() + QUOTA_WINDOW_MS;
          throw new MentorQuotaError(
            Math.max(Math.ceil((resetsAt - now.getTime()) / 1000), 1),
            limit,
          );
        }

        userMessage ??= await tx.aiMessage.create({
          data: {
            conversationId: conversation.id,
            role: AiMessageRole.USER,
            content: body.content,
            clientRequestId: body.requestId,
            createdAt: now,
          },
        });
        const assistant = await tx.aiMessage.create({
          data: {
            conversationId: conversation.id,
            role: AiMessageRole.ASSISTANT,
            content: '',
            status: AiMessageStatus.STREAMING,
            replyToId: userMessage.id,
            provider: this.provider.name,
            model: this.provider.model,
            // Just after the learner's message, so the order never depends on id ties.
            createdAt: new Date(Math.max(now.getTime(), userMessage.createdAt.getTime()) + 1),
          },
        });
        const event = await tx.aiUsageEvent.create({
          data: {
            userId,
            kind: AiUsageKind.MENTOR_MESSAGE,
            provider: this.provider.name,
            model: this.provider.model,
          },
          select: { id: true },
        });
        await tx.aiConversation.update({
          where: { id: conversation.id },
          data: {
            lastMessageAt: now,
            ...(conversation.title === DEFAULT_TITLE ? { title: titleFrom(body.content) } : {}),
          },
        });
        return { userMessage, replay: null, assistant, usageEventId: event.id };
      });
    } catch (error) {
      // The same request raced itself (double submit): one wins, the other waits for it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw inProgress();
      }
      throw error;
    }
  }

  /** Streams the reply for a prepared turn as mentor stream events. */
  async *run(turn: PreparedTurn, clientSignal: AbortSignal): AsyncGenerator<MentorStreamEvent> {
    const usage = () => this.mentor.usage(turn.userId);
    if (turn.replay) {
      yield {
        type: 'message.started',
        userMessage: toMessage(turn.userMessage),
        assistantMessageId: turn.replay.id,
        replay: true,
      };
      yield { type: 'message.delta', text: turn.replay.content };
      yield { type: 'message.completed', message: toMessage(turn.replay) };
      yield { type: 'usage.updated', usage: await usage() };
      return;
    }

    const assistant = turn.assistant!;
    yield {
      type: 'message.started',
      userMessage: toMessage(turn.userMessage),
      assistantMessageId: assistant.id,
      replay: false,
    };

    const started = Date.now();
    const timeout = AbortSignal.timeout(this.config.MENTOR_TIMEOUT_MS);
    const signal = AbortSignal.any([clientSignal, timeout]);
    let text = '';
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;
    try {
      const stream = this.provider.streamChat(
        {
          system: turn.system,
          messages: [...turn.history, { role: 'user', content: turn.userMessage.content }],
          maxOutputTokens: this.config.MENTOR_MAX_OUTPUT_TOKENS,
        },
        signal,
      );
      for await (const chunk of stream) {
        if (signal.aborted) throw new AiProviderError('cancelled', 'aborted');
        if (chunk.type === 'text' && chunk.text) {
          text += chunk.text;
          yield { type: 'message.delta', text: chunk.text };
        } else if (chunk.type === 'usage') {
          ({ inputTokens, outputTokens } = chunk);
        }
      }
      if (signal.aborted) throw new AiProviderError('cancelled', 'aborted');
      if (!text.trim()) throw new AiProviderError('unavailable', 'empty reply');

      const done = await this.finish(turn, AiMessageStatus.COMPLETED, {
        ...this.citations(turn, text),
        content: text,
        inputTokens,
        outputTokens,
        latencyMs: Date.now() - started,
        errorCode: null,
      });
      yield { type: 'message.completed', message: toMessage(done) };
      yield { type: 'usage.updated', usage: await usage() };
    } catch (error) {
      const cancelled = clientSignal.aborted;
      const timedOut = !cancelled && timeout.aborted;
      const code = cancelled
        ? MentorErrorCode.CANCELLED
        : timedOut
          ? MentorErrorCode.AI_TIMEOUT
          : MentorErrorCode.AI_UNAVAILABLE;
      if (!cancelled) {
        // Kind and adapter message only: never prompts, learner text or provider payloads.
        const kind = error instanceof AiProviderError ? error.kind : 'unexpected';
        const detail = error instanceof AiProviderError ? error.message : String(error);
        this.logger.warn(
          { provider: this.provider.name, kind, conversationId: turn.conversation.id },
          `Mentor reply failed: ${detail}`,
        );
      }
      const row = await this.finish(
        turn,
        cancelled ? AiMessageStatus.CANCELLED : AiMessageStatus.FAILED,
        {
          ...this.citations(turn, text),
          content: text,
          inputTokens,
          outputTokens,
          latencyMs: Date.now() - started,
          errorCode: code,
        },
      );
      if (cancelled) return; // The client has gone; nobody is listening.
      const failure = FAILURE_MESSAGES[code] ?? FAILURE_MESSAGES[MentorErrorCode.AI_UNAVAILABLE]!;
      // Outside production, say how to fix a local AI setup (Ollama not running, model missing).
      const hint = aiSetupHint(
        timedOut ? new AiProviderError('timeout', 'mentor timeout') : error,
        this.config,
      );
      yield {
        type: 'message.failed',
        code,
        message: hint ? `${failure} ${hint}` : failure,
        partial: text ? toMessage(row) : null,
      };
      yield { type: 'usage.updated', usage: await usage() };
    }
  }

  private async finish(
    turn: PreparedTurn,
    status: AiMessageStatus,
    result: {
      content: string;
      inputTokens: number | null;
      outputTokens: number | null;
      latencyMs: number;
      errorCode: string | null;
      sources: Prisma.InputJsonValue;
      grounded: boolean | null;
    },
  ): Promise<MessageRow> {
    const completedAt = new Date();
    const [row] = await this.db.$transaction([
      this.db.aiMessage.update({
        where: { id: turn.assistant!.id },
        data: { ...result, status, completedAt },
      }),
      this.db.aiUsageEvent.update({
        where: { id: turn.usageEventId! },
        data: {
          status,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          latencyMs: result.latencyMs,
        },
      }),
      this.db.aiConversation.update({
        where: { id: turn.conversation.id },
        data: { lastMessageAt: completedAt },
      }),
    ]);
    return row;
  }

  /** Marks replies orphaned by a crash or restart as failed, so the conversation isn't stuck. */
  private async expireStale(conversationId: string, now: Date): Promise<void> {
    await this.db.aiMessage.updateMany({
      where: {
        conversationId,
        status: AiMessageStatus.STREAMING,
        createdAt: { lt: new Date(now.getTime() - this.staleAfterMs) },
      },
      data: {
        status: AiMessageStatus.FAILED,
        errorCode: MentorErrorCode.AI_TIMEOUT,
        completedAt: now,
      },
    });
  }

  private async loadContext(userId: string, conversation: ConversationRow): Promise<PromptContext> {
    if (!conversation.courseId) return { type: 'GENERAL' };
    if (conversation.contextType === AiConversationContext.LESSON && conversation.lessonId) {
      return { type: 'LESSON', lesson: await this.learning.lesson(userId, conversation.lessonId) };
    }
    if (conversation.contextType === AiConversationContext.COURSE) {
      return {
        type: 'COURSE',
        course: await this.learning.learnerCourse(userId, conversation.courseId),
      };
    }
    return { type: 'GENERAL' };
  }

  private async systemPrompt(
    userId: string,
    context: PromptContext,
    sourced: { retrieval: PromptRetrieval; lessonRef: number | null },
  ): Promise<string> {
    const [mentor, profile] = await Promise.all([
      this.db.aiMentor.findUnique({ where: { userId } }),
      this.db.userProfile.findUnique({ where: { userId } }),
    ]);
    const preferences = preferencesSchema.partial().safeParse(profile?.preferences ?? {});
    const levels: Record<string, string> = {};
    for (const [domain, level] of Object.entries(
      (preferences.success ? preferences.data.levels : undefined) ?? {},
    )) {
      if (typeof level === 'string') levels[domain] = level;
    }
    const learner: LearnerFacts = {
      displayName: profile?.displayName ?? null,
      locale: profile?.locale ?? 'en',
      goals: profile?.learningGoals ?? [],
      levels,
    };
    return buildSystemPrompt({
      mentorName: mentor?.displayName ?? 'Mentor',
      style: mentor?.learningStyle ?? 'BALANCED',
      learner,
      context,
      lessonRef: sourced.lessonRef,
      retrieval: sourced.retrieval,
    });
  }

  /** Completed messages before this one, bounded. */
  private async history(conversationId: string, current: MessageRow): Promise<ChatTurn[]> {
    const rows = await this.db.aiMessage.findMany({
      where: {
        conversationId,
        status: AiMessageStatus.COMPLETED,
        createdAt: { lt: current.createdAt },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 40,
      select: { role: true, content: true },
    });
    return boundHistory(
      rows.reverse().map((row) => ({
        role: row.role === AiMessageRole.USER ? 'user' : 'assistant',
        content: row.content,
      })),
    );
  }
}
