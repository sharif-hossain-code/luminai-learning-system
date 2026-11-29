import { z } from 'zod';
import { messageSourceSchema } from './retrieval.js';

/**
 * The AI mentor (Phase 6): one private mentor configuration per learner, private
 * conversations, and replies streamed over Server-Sent Events.
 * See docs/architecture/ai-mentor.md.
 */

export const MENTOR_LEARNING_STYLES = [
  'BALANCED',
  'STEP_BY_STEP',
  'EXAMPLES_FIRST',
  'BRIEF',
] as const;
export const mentorLearningStyleSchema = z.enum(MENTOR_LEARNING_STYLES);
export type MentorLearningStyle = z.infer<typeof mentorLearningStyleSchema>;

export const MENTOR_NAME_MAX = 40;
export const CONVERSATION_TITLE_MAX = 80;
/** Longest learner message, in characters. */
export const MENTOR_MESSAGE_MAX = 4000;

const plainText = (max: number) =>
  z
    .string()
    .transform((value) =>
      value
        .normalize('NFC')
        // eslint-disable-next-line no-control-regex -- strip control characters except tab/newline
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, '')
        .trim(),
    )
    .pipe(z.string().min(1, 'Enter some text.').max(max, `Use at most ${max} characters.`));

const singleLine = (max: number) => plainText(max).transform((value) => value.replace(/\s+/g, ' '));

export const mentorProfileSchema = z.object({
  displayName: z.string(),
  learningStyle: mentorLearningStyleSchema,
  conversationCount: z.number().int(),
  updatedAt: z.iso.datetime().nullable(),
});
export type MentorProfile = z.infer<typeof mentorProfileSchema>;

export const updateMentorProfileRequestSchema = z
  .object({
    displayName: singleLine(MENTOR_NAME_MAX).optional(),
    learningStyle: mentorLearningStyleSchema.optional(),
  })
  .strict();
export type UpdateMentorProfileRequest = z.infer<typeof updateMentorProfileRequestSchema>;

export const MENTOR_CONTEXT_TYPES = ['GENERAL', 'COURSE', 'LESSON'] as const;
export const mentorContextTypeSchema = z.enum(MENTOR_CONTEXT_TYPES);
export type MentorContextType = z.infer<typeof mentorContextTypeSchema>;

export const mentorContextSchema = z.object({
  type: mentorContextTypeSchema,
  course: z.object({ id: z.uuid(), slug: z.string(), title: z.string() }).nullable(),
  lesson: z.object({ id: z.uuid(), title: z.string() }).nullable(),
});
export type MentorContext = z.infer<typeof mentorContextSchema>;

export const conversationSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  context: mentorContextSchema,
  lastMessageAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export type Conversation = z.infer<typeof conversationSchema>;

export const createConversationRequestSchema = z
  .object({
    title: singleLine(CONVERSATION_TITLE_MAX).optional(),
    /** A course the learner is enrolled in. */
    courseId: z.uuid().optional(),
    /** A lesson the learner can open. Its course becomes the course context. */
    lessonId: z.uuid().optional(),
  })
  .strict()
  .refine((value) => !(value.courseId && value.lessonId), {
    message: 'Give a course or a lesson, not both.',
    path: ['lessonId'],
  });
export type CreateConversationRequest = z.infer<typeof createConversationRequestSchema>;

export const updateConversationRequestSchema = z
  .object({ title: singleLine(CONVERSATION_TITLE_MAX) })
  .strict();
export type UpdateConversationRequest = z.infer<typeof updateConversationRequestSchema>;

export const conversationsQuerySchema = z.object({
  /** Only conversations about this lesson (the lesson panel resumes the latest one). */
  lessonId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ConversationsQuery = z.infer<typeof conversationsQuerySchema>;

export const messagesQuerySchema = z.object({
  /** Cursor from the previous page (older messages). */
  before: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;

export const MESSAGE_ROLES = ['USER', 'ASSISTANT'] as const;
export const MESSAGE_STATUSES = ['STREAMING', 'COMPLETED', 'FAILED', 'CANCELLED'] as const;
export const messageStatusSchema = z.enum(MESSAGE_STATUSES);
export type MessageStatus = z.infer<typeof messageStatusSchema>;

export const mentorMessageSchema = z.object({
  id: z.uuid(),
  role: z.enum(MESSAGE_ROLES),
  content: z.string(),
  status: messageStatusSchema,
  /** Assistant replies are AI-generated. */
  generatedBy: z.enum(['AI']).nullable(),
  replyToId: z.uuid().nullable(),
  /** For learner messages: the client's requestId, so a failed reply can be retried after a reload. */
  requestId: z.uuid().nullable(),
  /** Course passages the reply could draw on (Phase 7); `cited` marks the ones it cites. */
  sources: z.array(messageSourceSchema).default([]),
  /**
   * True when relevant course material backed the reply, false when the course had
   * nothing relevant (the reply is general guidance), null when no course was searched.
   */
  grounded: z.boolean().nullable().default(null),
  createdAt: z.iso.datetime(),
});
export type MentorMessage = z.infer<typeof mentorMessageSchema>;

export const messagePageSchema = z.object({
  items: z.array(mentorMessageSchema),
  /** Pass as `before` to load older messages; null at the start of the conversation. */
  nextCursor: z.string().nullable(),
});
export type MessagePage = z.infer<typeof messagePageSchema>;

export const sendMessageRequestSchema = z
  .object({
    /** Generated by the client per message. Resending the same id never duplicates the message. */
    requestId: z.uuid(),
    content: plainText(MENTOR_MESSAGE_MAX),
  })
  .strict();
export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;

export const mentorUsageSchema = z.object({
  /** Messages allowed in a rolling 24 hours. */
  limit: z.number().int(),
  used: z.number().int(),
  remaining: z.number().int(),
  /** When the oldest counted message leaves the window; null when nothing is counted. */
  resetsAt: z.iso.datetime().nullable(),
});
export type MentorUsage = z.infer<typeof mentorUsageSchema>;

/** Error codes in `message.failed` events (and 4xx bodies before a stream starts). */
export const MentorErrorCode = {
  /** The provider failed or returned nothing usable. Nothing is counted against the quota. */
  AI_UNAVAILABLE: 'AI_UNAVAILABLE',
  /** The reply took longer than the time limit. */
  AI_TIMEOUT: 'AI_TIMEOUT',
  /** The learner stopped the reply. */
  CANCELLED: 'CANCELLED',
} as const;

/** Server-Sent Events sent while a reply is generated. */
export const mentorStreamEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message.started'),
    userMessage: mentorMessageSchema,
    assistantMessageId: z.uuid(),
    /** True when this replays a reply already stored for the same requestId. */
    replay: z.boolean(),
  }),
  z.object({ type: z.literal('message.delta'), text: z.string() }),
  z.object({ type: z.literal('message.completed'), message: mentorMessageSchema }),
  z.object({
    type: z.literal('message.failed'),
    code: z.string(),
    message: z.string(),
    /** The stored (incomplete) reply, if any text arrived. */
    partial: mentorMessageSchema.nullable(),
  }),
  z.object({ type: z.literal('usage.updated'), usage: mentorUsageSchema }),
]);
export type MentorStreamEvent = z.infer<typeof mentorStreamEventSchema>;

export const MENTOR_DISCLOSURE =
  'The mentor is an AI. It can make mistakes, and course content is the source of truth.';
