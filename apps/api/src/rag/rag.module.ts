import { Global, Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module.js';
import { ContentIndexController } from './content-index.controller.js';
import { ContentIndexProcessor } from './content-index.processor.js';
import { ContentIndexQueue } from './content-index.queue.js';
import { ContentIndexer } from './content-indexer.service.js';
import { RetrievalService } from './retrieval.service.js';

/** Course retrieval (Phase 7): ingestion, the index and permission-aware search. */
@Global()
@Module({
  imports: [LearningModule],
  controllers: [ContentIndexController],
  providers: [ContentIndexer, ContentIndexProcessor, ContentIndexQueue, RetrievalService],
  exports: [ContentIndexer, ContentIndexProcessor, ContentIndexQueue, RetrievalService],
})
export class RagModule {}
