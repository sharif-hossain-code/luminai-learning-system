import {
  messageSourceSchema,
  type Conversation,
  type MentorMessage,
  type MentorProfile,
} from '@luminai/contracts';
import { z } from 'zod';
import type { Prisma } from '@luminai/database';

export const conversationInclude = {
  course: { select: { id: true, slug: true, title: true } },
} satisfies Prisma.AiConversationInclude;

export type ConversationRow = Prisma.AiConversationGetPayload<{
  include: typeof conversationInclude;
}>;
export type MessageRow = Prisma.AiMessageGetPayload<object>;

export const DEFAULT_TITLE = 'New conversation';

export function toConversation(row: ConversationRow): Conversation {
  const course = row.course
    ? { id: row.course.id, slug: row.course.slug, title: row.course.title }
    : null;
  // A course that was deleted leaves a general conversation behind.
  const type = course ? row.contextType : 'GENERAL';
  return {
    id: row.id,
    title: row.title,
    context: {
      type,
      course,
      lesson:
        type === 'LESSON' && row.lessonId
          ? { id: row.lessonId, title: row.lessonTitle ?? 'Lesson' }
          : null,
    },
    lastMessageAt: row.lastMessageAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

export function toMessage(row: MessageRow): MentorMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    status: row.status,
    generatedBy: row.role === 'ASSISTANT' ? 'AI' : null,
    replyToId: row.replyToId,
    requestId: row.role === 'USER' ? row.clientRequestId : null,
    sources: storedSources(row.sources),
    grounded: row.grounded,
    createdAt: row.createdAt.toISOString(),
  };
}

const sourcesSchema = z.array(messageSourceSchema);

/** Sources stored with a reply; anything malformed is dropped rather than shown. */
export function storedSources(value: unknown): MentorMessage['sources'] {
  const parsed = sourcesSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function toProfile(
  row: {
    displayName: string;
    learningStyle: MentorProfile['learningStyle'];
    updatedAt: Date;
  } | null,
  conversationCount: number,
): MentorProfile {
  return {
    displayName: row?.displayName ?? 'Mentor',
    learningStyle: row?.learningStyle ?? 'BALANCED',
    conversationCount,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

/** A title from the first message: its first line, at most 60 characters, cut at a word. */
export function titleFrom(content: string): string {
  const line =
    content
      .split('\n')
      .find((part) => part.trim())
      ?.trim()
      .replace(/\s+/g, ' ') ?? '';
  if (line.length <= 60) return line || DEFAULT_TITLE;
  const cut = line.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return `${(space > 30 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString('base64url');
}

export function decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
  const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const createdAt = new Date(iso ?? '');
  if (!id || Number.isNaN(createdAt.getTime()) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return { createdAt, id };
}
