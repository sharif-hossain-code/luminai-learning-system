/** Course retrieval indexing (Phase 7, ADR-008). Processed by the worker. */
export const CONTENT_INDEX_QUEUE = 'content-index';

export type ContentIndexJob =
  /** Build the index for one published version (after publishing, or a re-index). */
  | { type: 'index-version'; courseVersionId: string }
  /** Index every reachable version that lacks an up-to-date index (e.g. after archiving). */
  | { type: 'ensure-all' };
