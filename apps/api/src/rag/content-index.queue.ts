import { Injectable, Logger } from '@nestjs/common';
import { JobDispatcher } from '../jobs/job-dispatcher.js';
import { ContentIndexer } from './content-indexer.service.js';

/** Asks for indexing: records the request (so the studio shows it waiting), then queues it. */
@Injectable()
export class ContentIndexQueue {
  private readonly logger = new Logger(ContentIndexQueue.name);

  constructor(
    private readonly indexer: ContentIndexer,
    private readonly jobs: JobDispatcher,
  ) {}

  /** Never throws: callers have already committed their change. */
  async version(courseVersionId: string): Promise<void> {
    try {
      if (!(await this.indexer.request(courseVersionId))) return;
    } catch (error) {
      this.logger.error(
        `Could not record an index request: ${error instanceof Error ? error.name : 'error'}`,
      );
    }
    await this.jobs.dispatchContentIndex({ type: 'index-version', courseVersionId });
  }

  async ensureAll(): Promise<void> {
    await this.jobs.dispatchContentIndex({ type: 'ensure-all' });
  }
}
