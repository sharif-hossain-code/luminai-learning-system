import 'reflect-metadata';
import { courseSnapshotSchema } from '@luminai/contracts';
import { createPrismaClient } from '@luminai/database';
import { InvalidEnvironmentError, loadConfig } from '../config/env.schema.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { LearningService, RetrievalScope } from '../learning/learning.service.js';
import { createEmbeddingProvider } from '../rag/embeddings.js';
import { evaluateRetrieval, formatReport } from '../rag/eval/evaluate.js';
import { RETRIEVAL_DATASET } from '../rag/eval/retrieval-dataset.js';
import { RetrievalService } from '../rag/retrieval.service.js';

/**
 * Scores retrieval on the evaluation dataset with your configured embeddings,
 * against the demo catalogue in DATABASE_URL (load it with seed:demo, index it
 * with rag:index). Prints hit rate, MRR and the questions that missed.
 *
 *   pnpm --filter @luminai/api rag:eval
 */
async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof InvalidEnvironmentError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
  const client = createPrismaClient({ connectionString: config.DATABASE_URL, maxConnections: 2 });
  const embedder = createEmbeddingProvider(config);
  // The evaluation searches the whole catalogue, so it needs no learner or enrolment.
  const retrieval = new RetrievalService(
    { client } as PrismaService,
    null as unknown as LearningService,
    embedder,
    config,
  );
  try {
    const courses = await client.course.findMany({
      where: { publishedVersionId: { not: null } },
      select: { id: true, slug: true, publishedVersion: { select: { id: true, snapshot: true } } },
    });
    const scope: RetrievalScope[] = courses.map((course) => ({
      courseId: course.id,
      courseSlug: course.slug,
      versionId: course.publishedVersion!.id,
      openLessonIds: courseSnapshotSchema
        .parse(course.publishedVersion!.snapshot)
        .modules.flatMap((m) => m.lessons.map((l) => l.id)),
    }));
    let mode = 'NONE';
    const report = await evaluateRetrieval(RETRIEVAL_DATASET, async (question) => {
      const result = await retrieval.searchScope(scope, question);
      mode = result.mode;
      return result.passages;
    });
    console.log(
      formatReport(
        report,
        `Retrieval evaluation: ${RETRIEVAL_DATASET.length} questions, embeddings ${embedder?.key ?? 'none'}, search ${mode}, top ${config.RAG_TOP_K}`,
      ),
    );
  } finally {
    await client.$disconnect();
  }
}

await main();
