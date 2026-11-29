import { createHash } from 'node:crypto';
import type { CourseSnapshot } from '@luminai/contracts';
import { blockText } from './content-text.js';

/**
 * Splits a published course version into retrieval chunks (requirements §6.5).
 *
 * Chunks follow the lesson's own structure: a heading starts a new section, and a
 * section is packed into chunks of about TARGET characters at block (paragraph,
 * list, callout) boundaries, never mid-sentence unless a single block is huge.
 * Tiny sections are merged into the next one in the same lesson. Every chunk keeps
 * its course, module, lesson and section so answers can cite it.
 *
 * Only lesson content blocks and the course overview are indexed. Assessments
 * (with their answer keys) are never indexed.
 *
 * Bump CHUNKER_VERSION when these rules change: indexes built with another
 * version are reported as out of date and rebuilt.
 */
export const CHUNKER_VERSION = 'chunker-v1';

export const CHUNK_LIMITS = { target: 1_200, max: 1_600, min: 250 } as const;

export interface CourseChunk {
  position: number;
  moduleId: string | null;
  lessonId: string | null;
  moduleNumber: number | null;
  lessonNumber: number | null;
  courseTitle: string;
  moduleTitle: string | null;
  lessonTitle: string | null;
  sectionTitle: string | null;
  content: string;
  contentHash: string;
}

interface Section {
  title: string | null;
  parts: string[];
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32);

/** Splits one oversized block at sentence ends, then hard-wraps anything still too long. */
function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const sentences = text.match(/[^.!?\n]+(?:[.!?]+|\n|$)\s*/g) ?? [text];
  const out: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && current.length + sentence.length > max) {
      out.push(current.trim());
      current = '';
    }
    if (sentence.length > max) {
      for (let i = 0; i < sentence.length; i += max) out.push(sentence.slice(i, i + max).trim());
      continue;
    }
    current += sentence;
  }
  if (current.trim()) out.push(current.trim());
  return out.filter(Boolean);
}

/** Packs a section's blocks into chunks of about `target` characters. */
function pack(section: Section): Section[] {
  const out: Section[] = [];
  let parts: string[] = [];
  let size = 0;
  const flush = () => {
    if (parts.length) out.push({ title: section.title, parts });
    parts = [];
    size = 0;
  };
  for (const part of section.parts.flatMap((p) => splitLong(p, CHUNK_LIMITS.target))) {
    if (size && size + part.length > CHUNK_LIMITS.target) flush();
    parts.push(part);
    size += part.length + 2;
  }
  flush();
  return out;
}

/** Merges chunks shorter than `min` into the next one when the result still fits. */
function mergeSmall(sections: Section[]): Section[] {
  const out: Section[] = [];
  for (const section of sections) {
    const previous = out.at(-1);
    const length = (s: Section) => s.parts.join('\n\n').length;
    if (
      previous &&
      length(previous) < CHUNK_LIMITS.min &&
      length(previous) + length(section) <= CHUNK_LIMITS.max
    ) {
      const parts = [...previous.parts];
      if (section.title && section.title !== previous.title) parts.push(section.title);
      out[out.length - 1] = {
        title: previous.title ?? section.title,
        parts: [...parts, ...section.parts],
      };
    } else {
      out.push(section);
    }
  }
  return out;
}

function lessonSections(
  objectives: string[],
  blocks: CourseSnapshot['modules'][number]['lessons'][number]['content']['blocks'],
): Section[] {
  const sections: Section[] = [
    { title: null, parts: objectives.length ? [`Objectives: ${objectives.join('; ')}`] : [] },
  ];
  for (const block of blocks) {
    if (block.type === 'heading') {
      sections.push({ title: block.text.trim() || null, parts: [] });
      continue;
    }
    const text = blockText(block).trim();
    if (text) sections.at(-1)!.parts.push(text);
  }
  return mergeSmall(sections.filter((s) => s.parts.length).flatMap(pack));
}

function overview(snapshot: CourseSnapshot): string {
  const { course } = snapshot;
  const lines = [course.summary, course.description];
  if (course.outcomes.length) lines.push(`What you will learn: ${course.outcomes.join('; ')}.`);
  if (course.prerequisites.length)
    lines.push(`Before you start: ${course.prerequisites.join('; ')}.`);
  lines.push(
    snapshot.modules
      .map(
        (module, index) =>
          `Module ${index + 1}: ${module.title}${module.description ? `. ${module.description}` : ''} (${module.lessons.map((l) => l.title).join(', ')})`,
      )
      .join('\n'),
  );
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n\n');
}

export function chunkCourse(snapshot: CourseSnapshot): CourseChunk[] {
  const courseTitle = snapshot.course.title;
  const chunks: CourseChunk[] = [];
  const add = (chunk: Omit<CourseChunk, 'position' | 'contentHash' | 'courseTitle'>) => {
    chunks.push({
      ...chunk,
      courseTitle,
      position: chunks.length,
      contentHash: hash(chunk.content),
    });
  };

  for (const content of pack({ title: null, parts: [overview(snapshot)] })) {
    add({
      moduleId: null,
      lessonId: null,
      moduleNumber: null,
      lessonNumber: null,
      moduleTitle: null,
      lessonTitle: null,
      sectionTitle: 'Course overview',
      content: content.parts.join('\n\n'),
    });
  }

  snapshot.modules.forEach((module, moduleIndex) => {
    module.lessons.forEach((lesson, lessonIndex) => {
      for (const section of lessonSections(lesson.objectives, lesson.content.blocks)) {
        add({
          moduleId: module.id,
          lessonId: lesson.id,
          moduleNumber: moduleIndex + 1,
          lessonNumber: lessonIndex + 1,
          moduleTitle: module.title,
          lessonTitle: lesson.title,
          sectionTitle: section.title,
          content: section.parts.join('\n\n'),
        });
      }
    });
  });
  return chunks;
}

/** The text that gets embedded: where the chunk sits, then the chunk itself. */
export function embeddingText(chunk: CourseChunk): string {
  const path = [chunk.courseTitle, chunk.moduleTitle, chunk.lessonTitle, chunk.sectionTitle]
    .filter(Boolean)
    .join(' › ');
  return `${path}\n${chunk.content}`;
}
