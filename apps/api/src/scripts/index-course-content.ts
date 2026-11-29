import 'reflect-metadata';
import { createPrismaClient } from '@luminai/database';
import { InvalidEnvironmentError, loadConfig } from '../config/env.schema.js';
import type { PrismaService } from '../database/prisma.service.js';
import { ContentIndexer } from '../rag/content-indexer.service.js';
import { createEmbeddingProvider } from '../rag/embeddings.js';

/**
 * Builds the mentor's course index for every published version that lacks an
 * up-to-date one (Phase 7). Run it after loading demo courses, after changing
 * AI_EMBEDDING_MODEL, or with --force to rebuild everything.
 *
 *   pnpm --filter @luminai/api rag:index [--force]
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
  const indexer = new ContentIndexer({ client } as PrismaService, createEmbeddingProvider(config));
  try {
    console.log(`Indexing course content with embeddings: ${indexer.embeddingKey}`);
    const counts = await indexer.ensureAll(process.argv.includes('--force'));
    console.log(
      `Course index: ${counts.READY} ready, ${counts.PARTIAL} text-only (embeddings unavailable), ` +
        `${counts.FAILED} failed, ${counts.UP_TO_DATE} already up to date.`,
    );
    if (counts.PARTIAL) {
      console.log(
        'Text-only means the embedding model could not be reached. Is Ollama running, and did you ' +
          '`ollama pull` the model in AI_EMBEDDING_MODEL? Then run this again.',
      );
    }
    if (counts.FAILED) process.exitCode = 1;
  } finally {
    await client.$disconnect();
  }
}

await main();
