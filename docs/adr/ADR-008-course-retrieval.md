# ADR-008: Course retrieval with pgvector, hybrid search and per-learner scope

- Status: Accepted
- Date: 2026-11-29

## Context

Phase 7 lets the mentor answer from the learner's own courses and cite them (requirements §6.5, §14 Phase 7). It must index only published content, never return content the learner can't open, drop content that is unpublished or superseded, keep source metadata on every passage, survive an embedding model change, and resist prompt injection from course text. The AI stack is free and local (Ollama, ADR-007), and the first corpus is small: the demo catalogue is 6 courses, 16 lessons, 20 chunks.

## Decisions

1. **Index published snapshots only.** The input is a `course_versions.snapshot` (immutable, written at publish). Drafts and working copies never reach the index. Assessments (which carry answer keys) are never indexed. Publishing queues an `index-version` job after the transaction commits; archiving queues `ensure-all` so versions kept by enrolled learners stay indexed.
2. **One index per (version, embedding model, chunker version)** in `content_indexes`, with chunks in `content_chunks`. The embedding key (`ollama:nomic-embed-text`, `mock:hashing-v1-384`, or `none`) and `CHUNKER_VERSION` are stored, so changing the model or the chunking rules marks indexes out of date instead of mixing vectors from different models. A successful run deletes the version's other indexes. `pnpm --filter @luminai/api rag:index` rebuilds anything out of date (`--force` rebuilds all). Every run then prunes indexes for versions nobody can reach (superseded live versions, versions no archived-course learner kept); chunks go with their index (foreign key cascade).
3. **Chunk by the lesson's structure.** A heading starts a section; sections pack blocks into about 1,200 characters (1,600 at most), splitting only oversized blocks at sentence ends; sections under 250 characters merge into the next. Each course also gets an overview chunk (summary, outcomes, module list). The embedded text is prefixed with "course › module › lesson › section".
4. **Embeddings: Ollama `nomic-embed-text` by default**, free and about 270 MB, through `/api/embed` with its `search_document:` / `search_query:` prefixes. `AI_EMBEDDING_PROVIDER` defaults to the chat provider (`ollama`, or the deterministic hashing `mock` in tests); with `anthropic` it is `none`. If embedding fails at index time the chunks are still stored and the index is `PARTIAL` (keyword search only); if the question can't be embedded in `RAG_QUERY_TIMEOUT_MS`, that reply uses keyword search. Retrieval never fails a mentor reply.
5. **Hybrid search, fused by reciprocal rank.** Cosine similarity over pgvector and Postgres full-text search (weighted titles, OR of the question's words, built from letters and digits only so input can't change the query syntax) each return 20 candidates. A candidate must pass a relevance gate (similarity ≥ the provider's threshold, 0.5 for Ollama and `RAG_MIN_SIMILARITY` to override, or at least two shared question words), then RRF ranks them, with at most 2 per lesson and `RAG_TOP_K` (4) in total. Off-topic questions return nothing, and the mentor then says the course doesn't cover it.
6. **Scope is computed on the server for every message.** `LearningService.retrievalScope` returns, for each course the learner is enrolled in (not withdrawn), the version they follow and the lessons they can open now (locked modules excluded). Queries filter by those index ids and lesson ids before ranking. Course and lesson conversations search their course; general ones search all the learner's courses. A lesson conversation's own lesson is source 1 (its full text is already in the prompt), so its chunks are not offered twice.
7. **No approximate vector index yet.** Measured on the build machine (Postgres 16, pgvector 0.6, 50,000 random 768-dimension vectors in 250 indexes): exact search within a learner-sized scope (5 indexes, about 1,000 chunks) took **5–8 ms** using the B-tree on `index_id`; an exact scan of all 50,000 took 313 ms. Building HNSW took **4 min 13 s** and **197 MB** of index, and with the scope filter it was slower (53 ms), because HNSW filters after the graph search. Since retrieval is always scoped, the B-tree plus exact distance is faster and has perfect recall. Revisit when one learner's scope passes about 50,000 chunks (then use HNSW with pgvector 0.8 iterative scans, or partition by embedding key, since HNSW needs one fixed dimension per index).
8. **Citations are numbers the server controls.** The prompt lists sources as `<source id="1" title="Lesson 1.2 · …">`, escaped (text and attributes, control and bidi characters removed) inside `<retrieved_passages>`, after the trusted rules that say passages are data and to cite with `[n]`. The reply's `[n]` markers are matched against the sources the server offered; unknown numbers are ignored, so the model can't invent a source or link. Messages store `sources` (with `cited`) and `grounded` (true when it cites a source, false when the course had nothing relevant, null when nothing was searched). Prompt version `mentor-v2`.
9. **Quality is measured, not assumed.** `src/rag/eval/retrieval-dataset.ts` holds 28 questions over the demo catalogue (25 answerable, some paraphrased, 3 off-topic). The integration test runs it with the mock embeddings and requires hit@4 ≥ 90%, MRR ≥ 0.75 and every off-topic question rejected. `pnpm --filter @luminai/api rag:eval` runs it with your real embeddings and lists the misses.

## Results (mock embeddings, demo catalogue)

| Search                      | hit@4 | MRR  | Off-topic rejected |
| --------------------------- | ----- | ---- | ------------------ |
| Hybrid (hashing + text)     | 100%  | 0.87 | 100%               |
| Keywords only (no embedder) | 84%   | 0.69 | 100%               |

The mock embedding only matches shared words; real embeddings should do better on the paraphrased questions. The first run with `nomic-embed-text` happens on the developer's PC (Ollama downloads were blocked in the build environment).

## Consequences

- Indexing runs in the worker. In local development without the worker running, publishing leaves the index `PENDING` until the worker starts; `rag:index` does the same work from the command line.
- Re-indexing is idempotent and claims the index row, so two runs never write the same index at once.
- Course retrieval adds one embedding call and two small queries before each reply starts streaming.
- Retrieved text is still untrusted. The model has no tools, so the worst a malicious lesson can do is mislead the answer; content is written only by staff, and the reply stays labelled AI-generated.
