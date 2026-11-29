import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { PrismaService } from '../database/prisma.service.js';
import { LearningService, type RetrievalScope } from '../learning/learning.service.js';
import { CHUNKER_VERSION } from './chunker.js';
import {
  EMBEDDING_PROVIDER,
  terms,
  toVectorLiteral,
  type EmbeddingProvider,
} from './embeddings.js';
import { fuse, textQueryTerms, type Candidate, type RankOptions } from './ranking.js';

/** A course passage the learner is allowed to see, with where it came from. */
export interface Passage {
  chunkId: string;
  courseId: string;
  courseSlug: string;
  courseTitle: string;
  lessonId: string | null;
  lessonTitle: string | null;
  moduleNumber: number | null;
  lessonNumber: number | null;
  section: string | null;
  content: string;
  /** Cosine similarity to the question, when vector search ran. */
  similarity: number | null;
}

export interface RetrievalResult {
  /** False when there was nothing to search (no enrolments, or no index yet). */
  searched: boolean;
  mode: 'HYBRID' | 'TEXT_ONLY' | 'NONE';
  passages: Passage[];
}

export interface SearchOptions {
  /** Only this course (course and lesson conversations). */
  courseId?: string;
  /** Leave out this lesson (its full text is already in the prompt). */
  excludeLessonId?: string;
  topK?: number;
}

/** How many candidates each search returns before fusion. */
const CANDIDATES = 20;

interface ChunkHit {
  id: string;
  lesson_id: string | null;
  similarity?: number;
}

/**
 * Permission-aware course retrieval (requirements §6.5, ADR-008).
 *
 * The scope comes from the learner's own enrolments on the server: the version
 * each course is followed at and the lessons they can open now. Every query is
 * filtered to those indexes and lessons before ranking, so drafts, other courses,
 * superseded versions and locked lessons can never be returned. Retrieval never
 * fails a mentor reply: problems degrade to full-text search or no passages.
 */
@Injectable()
export class RetrievalService {
  private readonly logger = new Logger(RetrievalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly learning: LearningService,
    @Inject(EMBEDDING_PROVIDER) private readonly embedder: EmbeddingProvider | null,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  get rankOptions(): RankOptions {
    return {
      topK: this.config.RAG_TOP_K,
      minSimilarity: this.embedder?.minSimilarity ?? 1,
      minMatchedTerms: 2,
      perLesson: 2,
    };
  }

  async search(
    userId: string,
    question: string,
    options: SearchOptions = {},
  ): Promise<RetrievalResult> {
    const scope = await this.learning.retrievalScope(userId, options.courseId);
    return this.searchScope(scope, question, options);
  }

  /** Searches within an already computed scope (also used by the evaluation harness). */
  async searchScope(
    scope: RetrievalScope[],
    question: string,
    options: SearchOptions = {},
    rank: RankOptions = this.rankOptions,
  ): Promise<RetrievalResult> {
    const none: RetrievalResult = { searched: false, mode: 'NONE', passages: [] };
    if (!scope.length || !question.trim()) return none;

    const key = this.embedder?.key ?? 'none';
    // One searchable index per version: the current model's if ready, else the newest one.
    const indexes = await this.db.$queryRaw<
      { id: string; course_version_id: string; embedding_key: string; embedded: boolean }[]
    >`
      SELECT DISTINCT ON (ci.course_version_id)
        ci.id, ci.course_version_id, ci.embedding_key, ci.embedded_count > 0 AS embedded
      FROM content_indexes ci
      WHERE ci.course_version_id = ANY(${scope.map((s) => s.versionId)}::uuid[])
        AND ci.status IN ('READY', 'PARTIAL')
      ORDER BY ci.course_version_id,
        (ci.embedding_key = ${key} AND ci.chunker_version = ${CHUNKER_VERSION}) DESC,
        ci.finished_at DESC`;
    if (!indexes.length) return none;

    const lessonIds = scope
      .flatMap((s) => s.openLessonIds)
      .filter((id) => id !== options.excludeLessonId);
    const allIndexIds = indexes.map((i) => i.id);
    const vectorIndexIds = indexes
      .filter((i) => i.embedded && i.embedding_key === key)
      .map((i) => i.id);

    const queryVector = vectorIndexIds.length ? await this.embedQuery(question) : null;
    const lessonFilter = (alias: string) =>
      `(${alias}.lesson_id IS NULL OR ${alias}.lesson_id = ANY($2::uuid[]))`;

    const vectorHits: ChunkHit[] = queryVector
      ? await this.db.$queryRawUnsafe<ChunkHit[]>(
          `SELECT c.id, c.lesson_id, 1 - (c.embedding <=> $3::vector) AS similarity
           FROM content_chunks c
           WHERE c.index_id = ANY($1::uuid[]) AND c.embedding IS NOT NULL AND ${lessonFilter('c')}
           ORDER BY c.embedding <=> $3::vector, c.id
           LIMIT ${CANDIDATES}`,
          vectorIndexIds,
          lessonIds,
          toVectorLiteral(queryVector),
        )
      : [];

    const words = textQueryTerms(question);
    const textHits: ChunkHit[] = words.length
      ? await this.db.$queryRawUnsafe<ChunkHit[]>(
          `SELECT c.id, c.lesson_id
           FROM content_chunks c, to_tsquery('english', $3) q
           WHERE c.index_id = ANY($1::uuid[]) AND c.search_vector @@ q AND ${lessonFilter('c')}
           ORDER BY ts_rank_cd(c.search_vector, q) DESC, c.id
           LIMIT ${CANDIDATES}`,
          allIndexIds,
          lessonIds,
          words.join(' | '),
        )
      : [];

    const ids = [...new Set([...vectorHits, ...textHits].map((hit) => hit.id))];
    const rows = ids.length
      ? await this.db.contentChunk.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            courseId: true,
            lessonId: true,
            courseTitle: true,
            lessonTitle: true,
            moduleNumber: true,
            lessonNumber: true,
            sectionTitle: true,
            content: true,
          },
        })
      : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const questionTerms = new Set(terms(question));

    const candidates: Candidate[] = ids.map((id) => {
      const row = byId.get(id)!;
      const vectorIndex = vectorHits.findIndex((hit) => hit.id === id);
      const textIndex = textHits.findIndex((hit) => hit.id === id);
      const chunkTerms = new Set(
        terms(`${row.lessonTitle ?? ''} ${row.sectionTitle ?? ''} ${row.content}`),
      );
      return {
        id,
        lessonId: row.lessonId,
        similarity: vectorIndex >= 0 ? Number(vectorHits[vectorIndex]!.similarity) : null,
        vectorRank: vectorIndex >= 0 ? vectorIndex + 1 : null,
        textRank: textIndex >= 0 ? textIndex + 1 : null,
        matchedTerms: [...questionTerms].filter((t) => chunkTerms.has(t)).length,
      };
    });

    const slugs = new Map(scope.map((s) => [s.courseId, s.courseSlug]));
    const passages = fuse(candidates, {
      ...rank,
      topK: options.topK ?? rank.topK,
      // A one-word question ("BATNA?") can only match one word.
      minMatchedTerms: Math.min(rank.minMatchedTerms, Math.max(1, questionTerms.size)),
    }).map((candidate): Passage => {
      const row = byId.get(candidate.id)!;
      return {
        chunkId: row.id,
        courseId: row.courseId,
        courseSlug: slugs.get(row.courseId) ?? '',
        courseTitle: row.courseTitle,
        lessonId: row.lessonId,
        lessonTitle: row.lessonTitle,
        moduleNumber: row.moduleNumber,
        lessonNumber: row.lessonNumber,
        section: row.sectionTitle,
        content: row.content,
        similarity: candidate.similarity,
      };
    });
    return { searched: true, mode: queryVector ? 'HYBRID' : 'TEXT_ONLY', passages };
  }

  /** The question's embedding, or null (full-text search only) if the provider fails or is slow. */
  private async embedQuery(question: string): Promise<number[] | null> {
    if (!this.embedder) return null;
    try {
      const [vector] = await this.embedder.embed(
        [question],
        'query',
        AbortSignal.timeout(this.config.RAG_QUERY_TIMEOUT_MS),
      );
      return vector ?? null;
    } catch (error) {
      this.logger.warn(
        `Question embedding failed; using full-text search: ${error instanceof Error ? error.message : 'error'}`,
      );
      return null;
    }
  }
}
