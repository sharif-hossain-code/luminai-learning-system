import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { CONTENT_INDEX_QUEUE, type ContentIndexJob } from '../jobs/content-index-jobs.js';
import { ContentIndexProcessor } from './content-index.processor.js';

/** Consumes the content index queue, one course at a time (embedding is the heavy part). */
@Injectable()
export class ContentIndexWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ContentIndexWorker.name);
  private worker?: Worker<ContentIndexJob>;
  private connection?: Redis;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly processor: ContentIndexProcessor,
  ) {}

  onModuleInit(): void {
    this.connection = new Redis(this.config.REDIS_URL, { maxRetriesPerRequest: null });
    this.worker = new Worker<ContentIndexJob>(
      CONTENT_INDEX_QUEUE,
      (job) => this.processor.process(job.data),
      { connection: this.connection, concurrency: 1 },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.warn(
        `Content index job ${job?.name ?? 'unknown'} attempt ${job?.attemptsMade ?? '?'} failed: ${error.name}`,
      );
    });
    this.worker.on('error', (error) =>
      this.logger.error(`Content index worker error: ${error.name}`),
    );
    this.logger.log('Content index worker started');
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.connection?.quit().catch(() => undefined);
  }
}
