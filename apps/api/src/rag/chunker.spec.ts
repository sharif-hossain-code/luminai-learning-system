import type { CourseSnapshot } from '@luminai/contracts';
import { describe, expect, it } from 'vitest';
import { CHUNK_LIMITS, chunkCourse, embeddingText } from './chunker.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const para = (text: string) => ({ type: 'paragraph' as const, content: [{ text }] });

function snapshot(
  blocks: CourseSnapshot['modules'][number]['lessons'][number]['content']['blocks'],
): CourseSnapshot {
  return {
    snapshotSchemaVersion: 2,
    course: {
      id: id(1),
      slug: 'speaking',
      title: 'Speaking up',
      summary: 'Speak clearly.',
      description: 'A short course.',
      categoryId: id(2),
      level: 'BEGINNER',
      estimatedMinutes: 30,
      outcomes: ['Open a talk'],
      prerequisites: [],
      keywords: [],
      coverObjectKey: null,
    },
    modules: [
      {
        id: id(3),
        title: 'Plan',
        description: '',
        isRequired: true,
        lessons: [
          {
            id: id(4),
            title: 'Openings',
            type: 'TEXT',
            objectives: ['Open with intent'],
            content: { schemaVersion: 1, blocks },
            estimatedMinutes: 5,
            completionRule: 'MARK_COMPLETE',
            isRequired: true,
            resources: [],
          },
        ],
      },
    ],
    assessments: [
      {
        id: id(9),
        moduleId: id(3),
        title: 'Quiz',
        // The answer key must never reach the index.
        questions: [{ prompt: 'SECRET-ANSWER-KEY' }],
      },
    ],
  } as unknown as CourseSnapshot;
}

describe('chunkCourse', () => {
  it('starts with a course overview, then splits lessons at headings', () => {
    const chunks = chunkCourse(
      snapshot([
        para('Intro '.repeat(60)),
        { type: 'heading', level: 2, text: 'Questions' },
        para('Ask a question your audience already has. '.repeat(10)),
        { type: 'heading', level: 2, text: 'Stories' },
        para('Tell a short story with a turn. '.repeat(10)),
      ]),
    );
    expect(chunks[0]).toMatchObject({ lessonId: null, sectionTitle: 'Course overview' });
    expect(chunks[0]!.content).toContain('Module 1: Plan (Openings)');
    const lessonChunks = chunks.filter((c) => c.lessonId === id(4));
    expect(lessonChunks.map((c) => c.sectionTitle)).toEqual([null, 'Questions', 'Stories']);
    expect(lessonChunks[0]!.content).toContain('Objectives: Open with intent');
    for (const chunk of lessonChunks) {
      expect(chunk).toMatchObject({ moduleNumber: 1, lessonNumber: 1, lessonTitle: 'Openings' });
    }
    expect(chunks.map((c) => c.position)).toEqual(chunks.map((_, i) => i));
  });

  it('never indexes assessments or their answer keys', () => {
    const chunks = chunkCourse(snapshot([para('Hello there.')]));
    expect(JSON.stringify(chunks)).not.toContain('SECRET-ANSWER-KEY');
  });

  it('packs long sections into bounded chunks at block boundaries', () => {
    const blocks = Array.from({ length: 12 }, (_, i) =>
      para(`Paragraph ${i}. ${'word '.repeat(70)}`),
    );
    const chunks = chunkCourse(snapshot(blocks)).filter((c) => c.lessonId);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) expect(chunk.content.length).toBeLessThanOrEqual(CHUNK_LIMITS.max);
    // Nothing is lost or duplicated.
    const text = chunks.map((c) => c.content).join('\n\n');
    for (let i = 0; i < 12; i += 1) expect(text.split(`Paragraph ${i}.`)).toHaveLength(2);
  });

  it('splits one huge paragraph at sentence ends', () => {
    const chunks = chunkCourse(
      snapshot([para('A sentence that keeps going. '.repeat(200))]),
    ).filter((c) => c.lessonId);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(CHUNK_LIMITS.max);
      expect(chunk.content.slice(-30)).toMatch(/\.$/);
    }
  });

  it('merges tiny sections into the next one', () => {
    const chunks = chunkCourse(
      snapshot([
        { type: 'heading', level: 2, text: 'A' },
        para('Short.'),
        { type: 'heading', level: 2, text: 'B' },
        para('Also short.'),
      ]),
    ).filter((c) => c.lessonId);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.content).toContain('Short.');
    expect(chunks[0]!.content).toContain('Also short.');
  });

  it('is deterministic, with stable content hashes', () => {
    const a = chunkCourse(snapshot([para('Same text.')]));
    const b = chunkCourse(snapshot([para('Same text.')]));
    expect(a).toEqual(b);
    expect(a[1]!.contentHash).toMatch(/^[0-9a-f]{32}$/);
  });

  it('embeds the chunk with where it sits', () => {
    const [, chunk] = chunkCourse(snapshot([para('Hello.')]));
    expect(embeddingText(chunk!)).toMatch(/^Speaking up › Plan › Openings\n/);
  });
});
