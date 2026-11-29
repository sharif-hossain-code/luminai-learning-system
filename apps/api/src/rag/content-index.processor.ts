import { Injectable } from '@nestjs/common';
import type { ContentIndexJob } from '../jobs/content-index-jobs.js';
import { ContentIndexer } from './content-indexer.service.js';

/** Runs content index jobs, in the worker or inline (tests). */
@Injectable()
export class ContentIndexProcessor {
  constructor(private readonly indexer: ContentIndexer) {}

  async process(job: ContentIndexJob): Promise<void> {
    if (job.type === 'index-version') {
      const outcome = await this.indexer.indexVersion(job.courseVersionId);
      // A failed run is retried by the queue; BUSY means another run is on it.
      if (outcome === 'FAILED') throw new Error('Content indexing failed');
      return;
    }
    await this.indexer.ensureAll();
  }
}
