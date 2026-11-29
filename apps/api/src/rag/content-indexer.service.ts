import { Inject, Injectable, Logger } from '@nestjs/common';
import { courseSnapshotSchema, type ContentIndexSummary } from '@luminai/contracts';
import { ContentIndexStatus, type Prisma } from '@luminai/database';
import { AiProviderError } from '../ai/ai-provider.js';
import { PrismaService } from '../database/prisma.service.js';
import { CHUNKER_VERSION, chunkCourse, embeddingText } from './chunker.js';
import { EMBEDDING_PROVIDER, toVectorLiteral, type EmbeddingProvider } from './embeddings.js';

/** Stored on indexes built without embeddings (full-text search only). */
export const NO_EMBEDDINGS = 'none';

/** Embedding a whole course may take a while on a laptop; past this the index is text-only. */
const EMBED_TIMEOUT_MS = 5 * 60_000;
/** An index stuck INDEXING longer than this (a crashed worker) may be claimed again. */
const STALE_INDEXING_MS = 15 * 60_000;

export type IndexOutcome = 'READY' | 'PARTIAL' | 'FAILED' | 'BUSY' | 'GONE';

/**
 * The content ingestion pipeline (requirements §6.5, ADR-008): published version
 * snapshot → chunks → embeddings → `content_chunks`, one index per version,
 * embedding model and chunker version. Runs in the worker (or inline in tests).
 *
 * Drafts are never indexed: the only input is an immutable published snapshot.
 * After each run, indexes nobody can reach any more (superseded versions,
 * other embedding models) are deleted with their chunks.
 */
@Injectable()
export class ContentIndexer {
  private readonly logger = new Logger(ContentIndexer.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMBEDDING_PROVIDER) private readonly embedder: EmbeddingProvider | null,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  get embeddingKey(): string {
    return this.embedder?.key ?? NO_EMBEDDINGS;
  }

  /** Records that a version needs (re)indexing. Returns false when it no longer exists. */
  async request(courseVersionId: string): Promise<boolean> {
    const version = await this.db.courseVersion.findUnique({
      where: { id: courseVersionId },
      select: { courseId: true },
    });
    if (!version) return false;
    await this.db.contentIndex.upsert({
      where: this.uniqueKey(courseVersionId),
      create: {
        courseId: version.courseId,
        courseVersionId,
        embeddingKey: this.embeddingKey,
        chunkerVersion: CHUNKER_VERSION,
      },
      update: {},
    });
    await this.db.contentIndex.updateMany({
      where: { ...this.whereKey(courseVersionId), status: { not: ContentIndexStatus.INDEXING } },
      data: { status: ContentIndexStatus.PENDING, requestedAt: new Date(), errorCode: null },
    });
    return true;
  }

  private whereKey(courseVersionId: string) {
    return {
      courseVersionId,
      embeddingKey: this.embeddingKey,
      chunkerVersion: CHUNKER_VERSION,
    };
  }

  private uniqueKey(courseVersionId: string) {
    return { courseVersionId_embeddingKey_chunkerVersion: this.whereKey(courseVersionId) };
  }

  /** Builds the index for one published version. Safe to run twice: a second run waits its turn. */
  async indexVersion(courseVersionId: string): Promise<IndexOutcome> {
    if (!(await this.request(courseVersionId))) return 'GONE';
    const started = Date.now();
    const claimed = await this.db.contentIndex.updateMany({
      where: {
        ...this.whereKey(courseVersionId),
        OR: [
          { status: { not: ContentIndexStatus.INDEXING } },
          { startedAt: { lt: new Date(started - STALE_INDEXING_MS) } },
        ],
      },
      data: { status: ContentIndexStatus.INDEXING, startedAt: new Date(started) },
    });
    if (claimed.count === 0) return 'BUSY';
    const index = await this.db.contentIndex.findUniqueOrThrow({
      where: this.uniqueKey(courseVersionId),
      include: { courseVersion: { select: { snapshot: true } } },
    });

    try {
      const snapshot = courseSnapshotSchema.parse(index.courseVersion.snapshot);
      const chunks = chunkCourse(snapshot);

      let vectors: number[][] | null = null;
      let errorCode: string | null = null;
      if (this.embedder && chunks.length) {
        try {
          vectors = await this.embedder.embed(
            chunks.map(embeddingText),
            'document',
            AbortSignal.timeout(EMBED_TIMEOUT_MS),
          );
        } catch (error) {
          errorCode = 'EMBEDDINGS_UNAVAILABLE';
          this.logger.warn(
            { courseVersionId, kind: error instanceof AiProviderError ? error.kind : 'unexpected' },
            `Embedding failed; the course is searchable by text only: ${error instanceof Error ? error.message : 'error'}`,
          );
        }
      }

      const status =
        this.embedder && !vectors ? ContentIndexStatus.PARTIAL : ContentIndexStatus.READY;
      await this.db.$transaction(async (tx) => {
        await tx.contentChunk.deleteMany({ where: { indexId: index.id } });
        for (const [i, chunk] of chunks.entries()) {
          const vector = vectors?.[i];
          await tx.$executeRaw`
            INSERT INTO content_chunks (index_id, course_id, course_version_id, module_id, lesson_id,
              module_number, lesson_number, position, course_title, module_title, lesson_title,
              section_title, content, content_hash, embedding)
            VALUES (${index.id}::uuid, ${index.courseId}::uuid, ${courseVersionId}::uuid,
              ${chunk.moduleId}::uuid, ${chunk.lessonId}::uuid, ${chunk.moduleNumber},
              ${chunk.lessonNumber}, ${chunk.position}, ${chunk.courseTitle}, ${chunk.moduleTitle},
              ${chunk.lessonTitle}, ${chunk.sectionTitle}, ${chunk.content}, ${chunk.contentHash},
              ${vector ? toVectorLiteral(vector) : null}::vector)`;
        }
        await tx.contentIndex.update({
          where: { id: index.id },
          data: {
            status,
            chunkCount: chunks.length,
            embeddedCount: vectors ? chunks.length : 0,
            errorCode,
            finishedAt: new Date(),
            durationMs: Date.now() - started,
          },
        });
        // This version's older indexes (another model or chunker) are replaced by this one.
        await tx.contentIndex.deleteMany({ where: { courseVersionId, id: { not: index.id } } });
      });
      await this.prune();
      this.logger.log(
        `Indexed course version ${courseVersionId}: ${chunks.length} chunks, ${status}, ${Date.now() - started} ms`,
      );
      return status;
    } catch (error) {
      await this.db.contentIndex.update({
        where: { id: index.id },
        data: {
          status: ContentIndexStatus.FAILED,
          errorCode: 'INDEXING_FAILED',
          finishedAt: new Date(),
          durationMs: Date.now() - started,
        },
      });
      this.logger.error(
        { courseVersionId },
        `Indexing failed: ${error instanceof Error ? error.name : 'error'}`,
      );
      return 'FAILED';
    }
  }

  /**
   * Versions a learner can still reach: the live version of each published or
   * archived course (republishing replaces it) and, for archived courses, the
   * versions enrolled learners kept.
   */
  private reachableVersionsSql() {
    return `
      SELECT c.published_version_id AS id FROM courses c
      WHERE c.published_version_id IS NOT NULL
      UNION
      SELECT e.course_version_id FROM enrollments e
      JOIN courses c ON c.id = e.course_id
      WHERE c.status = 'ARCHIVED' AND e.status <> 'WITHDRAWN'`;
  }

  /** Deletes indexes (and their chunks) for versions nobody can reach. Returns how many. */
  async prune(): Promise<number> {
    return this.db.$executeRawUnsafe(
      `DELETE FROM content_indexes WHERE course_version_id NOT IN (${this.reachableVersionsSql()})`,
    );
  }

  /**
   * Indexes every reachable version that lacks an up-to-date index (for example
   * after changing the embedding model). `force` rebuilds them all.
   */
  async ensureAll(force = false): Promise<Record<IndexOutcome | 'UP_TO_DATE', number>> {
    const rows = await this.db.$queryRawUnsafe<{ id: string }[]>(
      `SELECT r.id FROM (${this.reachableVersionsSql()}) r
       WHERE $1 OR NOT EXISTS (
         SELECT 1 FROM content_indexes ci
         WHERE ci.course_version_id = r.id AND ci.embedding_key = $2
           AND ci.chunker_version = $3 AND ci.status = 'READY')`,
      force,
      this.embeddingKey,
      CHUNKER_VERSION,
    );
    const counts = { READY: 0, PARTIAL: 0, FAILED: 0, BUSY: 0, GONE: 0, UP_TO_DATE: 0 };
    const total = await this.db.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM (${this.reachableVersionsSql()}) r`,
    );
    counts.UP_TO_DATE = (total[0]?.n ?? 0) - rows.length;
    for (const row of rows) counts[await this.indexVersion(row.id)] += 1;
    await this.prune();
    return counts;
  }

  /** The index status for a course's live version (Course studio). */
  async summary(courseId: string, canReindex: boolean): Promise<ContentIndexSummary> {
    const course = await this.db.course.findUniqueOrThrow({
      where: { id: courseId },
      select: { publishedVersion: { select: { id: true, version: true } } },
    });
    const version = course.publishedVersion;
    const base: ContentIndexSummary = {
      courseId,
      version: version?.version ?? null,
      status: 'NOT_INDEXED',
      chunkCount: 0,
      embeddedCount: 0,
      embeddingKey: null,
      current: false,
      searchMode: 'NONE',
      errorCode: null,
      requestedAt: null,
      finishedAt: null,
      canReindex: canReindex && version !== null,
    };
    if (!version) return base;
    const indexes = await this.db.contentIndex.findMany({
      where: { courseVersionId: version.id },
      orderBy: { requestedAt: 'desc' },
    });
    const isCurrent = (row: (typeof indexes)[number]) =>
      row.embeddingKey === this.embeddingKey && row.chunkerVersion === CHUNKER_VERSION;
    const shown = indexes.find(isCurrent) ?? indexes[0];
    if (!shown) return base;
    const searchable = (row: (typeof indexes)[number]) =>
      row.status === ContentIndexStatus.READY || row.status === ContentIndexStatus.PARTIAL;
    const active = [...indexes]
      .filter(searchable)
      .sort((a, b) => Number(isCurrent(b)) - Number(isCurrent(a)))[0];
    return {
      ...base,
      status: shown.status,
      chunkCount: shown.chunkCount,
      embeddedCount: shown.embeddedCount,
      embeddingKey: shown.embeddingKey,
      current: isCurrent(shown),
      searchMode: !active
        ? 'NONE'
        : active.embeddedCount > 0 &&
            active.embeddingKey === this.embeddingKey &&
            active.status === ContentIndexStatus.READY
          ? 'HYBRID'
          : 'TEXT_ONLY',
      errorCode: shown.errorCode,
      requestedAt: shown.requestedAt.toISOString(),
      finishedAt: shown.finishedAt?.toISOString() ?? null,
    };
  }

  /** The live version to (re)index for a course, if it has one. */
  async liveVersionId(courseId: string): Promise<string | null> {
    const course = await this.db.course.findUnique({
      where: { id: courseId },
      select: { publishedVersionId: true },
    });
    return course?.publishedVersionId ?? null;
  }
}

export type ContentChunkRow = Prisma.ContentChunkGetPayload<object>;
