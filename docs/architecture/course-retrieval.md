# Course retrieval (RAG)

How the mentor finds and cites course material (Phase 7). Decisions and measurements are in ADR-008.

## Flow

```
publish ──▶ content-index job (worker) ──▶ chunk snapshot ──▶ embed (Ollama) ──▶ content_chunks
                                                                 │ fails → stored, PARTIAL (keywords only)
mentor message ──▶ retrievalScope (enrolled, not withdrawn, unlocked lessons)
               ──▶ active index per version ──▶ vector top 20 + full-text top 20
               ──▶ relevance gate + RRF (≤2 per lesson, top 4) ──▶ numbered <source> tags in the prompt
               ──▶ reply cites [n] ──▶ sources stored with cited flags ──▶ chips under the reply
```

## Data

| Table             | What it holds                                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `content_indexes` | One per course version, embedding key and chunker version: status (`PENDING`, `INDEXING`, `READY`, `PARTIAL`, `FAILED`), counts, timings.    |
| `content_chunks`  | Section text with course, module, lesson and section titles and numbers, a content hash, a `vector` embedding and a trigger-filled tsvector. |
| `ai_messages`     | New `sources` (JSON, `MessageSource[]` with `cited`) and `grounded` columns.                                                                 |

## API

| Route                                      | Who                 | What                                                                    |
| ------------------------------------------ | ------------------- | ----------------------------------------------------------------------- |
| `GET /admin/courses/{id}/content-index`    | Course owner, admin | Status of the live version's index (`ContentIndexSummary`)              |
| `POST /admin/courses/{id}/content-index`   | Admin               | Re-index the live version (202; 409 if never published)                 |
| `POST /mentor/conversations/{id}/messages` | Learner             | Unchanged stream; `message.completed` now carries `sources`, `grounded` |

## Configuration

| Variable                | Default                | Meaning                                                                   |
| ----------------------- | ---------------------- | ------------------------------------------------------------------------- |
| `AI_EMBEDDING_PROVIDER` | follows `AI_PROVIDER`  | `ollama`, `mock` (tests, refused in production) or `none` (keywords only) |
| `AI_EMBEDDING_MODEL`    | `nomic-embed-text`     | Any Ollama embedding model; changing it marks indexes out of date         |
| `RAG_TOP_K`             | `4`                    | Passages per reply                                                        |
| `RAG_MIN_SIMILARITY`    | provider default (0.5) | Cosine similarity that counts as relevant                                 |
| `RAG_QUERY_TIMEOUT_MS`  | `8000`                 | Time to embed a question before falling back to keywords                  |

## Commands

- `pnpm --filter @luminai/api rag:index [--force]`: index everything missing or out of date.
- `pnpm --filter @luminai/api rag:eval`: score retrieval on the evaluation dataset with your embeddings.

## Screens

Designed first in `designs/luminai-canvas/project/Retrieval.dc.html` (project files): numbered citation badges and source chips under replies, the "General guidance" label, "Related in your course", the lesson panel's "From:" line, and the Course studio "Mentor search" panel and its states.

## Where things live

- Chunking: `apps/api/src/rag/chunker.ts`
- Embeddings: `apps/api/src/rag/embeddings.ts`
- Indexing, pruning, status: `apps/api/src/rag/content-indexer.service.ts`, worker `content-index.worker.ts`
- Search and ranking: `apps/api/src/rag/retrieval.service.ts`, `ranking.ts`
- Prompt: `apps/api/src/mentor/prompt.ts` (`mentor-v2`); citations: `citedRefs` in `@luminai/contracts`
- Evaluation: `apps/api/src/rag/eval/`
- Web: `apps/web/src/components/mentor/message-sources.tsx`, `apps/web/src/components/studio/mentor-search-panel.tsx`
