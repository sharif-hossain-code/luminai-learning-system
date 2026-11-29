import { z } from 'zod';

/**
 * Course retrieval (Phase 7): published lessons are split into sections, embedded
 * and searched so the mentor can answer from the learner's own courses and cite
 * them. See docs/architecture/course-retrieval.md.
 */

/** A course passage given to the mentor for one reply, numbered as the model saw it. */
export const messageSourceSchema = z.object({
  /** The number the reply cites, as in "[1]". */
  ref: z.number().int().min(1),
  courseId: z.uuid(),
  courseSlug: z.string(),
  courseTitle: z.string(),
  /** Null for the course overview. */
  lessonId: z.uuid().nullable(),
  lessonTitle: z.string().nullable(),
  /** 1-based module and lesson numbers in the published version ("lesson 2.1"). */
  moduleNumber: z.number().int().nullable(),
  lessonNumber: z.number().int().nullable(),
  /** The heading inside the lesson, when the passage sits under one. */
  section: z.string().nullable(),
  /** True when the reply cites this source. */
  cited: z.boolean(),
});
export type MessageSource = z.infer<typeof messageSourceSchema>;

/** Pulls the source numbers cited in a reply ("[1]", "[2, 3]"), keeping only known ones. */
export function citedRefs(text: string, known: readonly number[]): number[] {
  const allowed = new Set(known);
  const found = new Set<number>();
  for (const match of text.matchAll(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g)) {
    for (const part of (match[1] ?? '').split(',')) {
      const ref = Number(part.trim());
      if (allowed.has(ref)) found.add(ref);
    }
  }
  return [...found].sort((a, b) => a - b);
}

/** A short label for a source: "Lesson 2.1 · The rule of three" or "Course overview". */
export function sourceLabel(
  source: Pick<MessageSource, 'lessonTitle' | 'moduleNumber' | 'lessonNumber'>,
): string {
  if (!source.lessonTitle) return 'Course overview';
  return source.moduleNumber && source.lessonNumber
    ? `Lesson ${source.moduleNumber}.${source.lessonNumber} · ${source.lessonTitle}`
    : source.lessonTitle;
}

export const CONTENT_INDEX_STATUSES = [
  'NOT_INDEXED',
  'PENDING',
  'INDEXING',
  'READY',
  'PARTIAL',
  'FAILED',
] as const;
export const contentIndexStatusSchema = z.enum(CONTENT_INDEX_STATUSES);
export type ContentIndexStatus = z.infer<typeof contentIndexStatusSchema>;

/** The mentor index for a course's live version (Course studio). */
export const contentIndexSummarySchema = z.object({
  courseId: z.uuid(),
  /** The version learners follow; null when the course was never published. */
  version: z.number().int().nullable(),
  status: contentIndexStatusSchema,
  chunkCount: z.number().int(),
  embeddedCount: z.number().int(),
  /** Embedding model, e.g. "ollama:nomic-embed-text:768"; "none" means full-text search only. */
  embeddingKey: z.string().nullable(),
  /** False when the index was built with another embedding model or chunker (re-index to update). */
  current: z.boolean(),
  /** How retrieval searches this course right now. */
  searchMode: z.enum(['HYBRID', 'TEXT_ONLY', 'NONE']),
  errorCode: z.string().nullable(),
  requestedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  /** Whether the caller may start a re-index (administrators). */
  canReindex: z.boolean(),
});
export type ContentIndexSummary = z.infer<typeof contentIndexSummarySchema>;
