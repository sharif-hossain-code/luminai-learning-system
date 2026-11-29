# ADR-007: One AI provider interface; free open-source models through Ollama, with a mock and a Claude adapter

- Status: Accepted. The product owner chose a free open-source model (28 Nov 2026, A6)
- Date: 2026-11-28

## Context

Phase 6 adds a text AI mentor: private conversations, replies streamed as they are written, a daily allowance, timeouts and cancellation. Phase 5 left the feedback on written quiz answers on a built-in mock until a provider was chosen. Requirements §14 ask for a provider abstraction, a mock provider and one production adapter. The provider must be swappable, and no prompt, reply or key may leak into logs or errors.

## Decisions

1. **One interface for every AI call** (`apps/api/src/ai/ai-provider.ts`). `AiProvider.streamChat(input, signal)` yields text, usage and a stop reason; `completeChat` collects it for non-streaming callers. Optional capabilities (`supports('embeddings')`) leave room for RAG (Phase 7) and speech (Phase 8). Providers throw `AiProviderError` with a kind (`unavailable`, `timeout`, `cancelled`, `refused`, `invalid_request`, `rate_limited`); provider messages never reach learners or logs.
2. **The mock is the code default and is used by every test.** `AI_PROVIDER=mock` gives deterministic, clearly labelled practice replies with no network, plus test directives (`[[mock:fail]]`, `[[mock:fail-midway]]`, `[[mock:slow]]`, `[[mock:empty]]`). Configuration refuses the mock when `NODE_ENV=production`, and refuses Claude without `AI_API_KEY`. `.env.example` sets `ollama`.
3. **Free open-source models through Ollama are the chosen provider** (`ollama-provider.ts`, product owner, 28 Nov). Ollama runs models such as Llama 3.2 or Qwen 2.5 on the developer's PC or on a server we run, costs nothing per message, and keeps learner text on our own machines. The adapter calls Ollama's `/api/chat` stream with `fetch` (no SDK), passes the JSON schema as `format` for writing feedback, and needs no key (`AI_API_KEY` is sent as a bearer token if a proxy requires one). Default model `llama3.2` (3B, runs without a GPU); `AI_MODEL` picks any pulled model and `AI_BASE_URL` points at a remote server. Small models give weaker answers than hosted ones, so the mentor stays labelled "AI-generated" and course content stays the source of truth.
   **Claude stays available** (`anthropic-provider.ts`, `@anthropic-ai/sdk` pinned, default `claude-opus-5-5`, effort and server-side fallback) if a hosted model is wanted later; switching is a config change.
4. **Prompts are versioned and treat course text as data** (`apps/api/src/mentor/prompt.ts`, `mentor-v1`). Lesson text, titles and learner profile values are escaped and wrapped in tags the instructions describe as reference data, so instructions inside a lesson are ignored. Context is bounded (lesson text 12k characters, outline 4k, history 20 turns / 24k characters).
5. **Replies stream over Server-Sent Events** from `POST /mentor/conversations/{id}/messages`: `message.started`, `message.delta`, `message.completed` or `message.failed`, then `usage.updated`. The web proxy passes event streams through unbuffered. The assistant message is stored as `STREAMING` first and finished as `COMPLETED`, `FAILED` or `CANCELLED`, keeping any partial text.
6. **Each send carries a client `requestId`**, unique per conversation. Resending a completed request replays the stored reply; a failed or cancelled one is regenerated in place; one still streaming gets 409 `MESSAGE_IN_PROGRESS`. Reusing an id with different text is 409. Messages are never duplicated.
7. **The daily allowance is a rolling 24 hours** counted from an `ai_usage_events` ledger (no content, kept when conversations are deleted). A per-learner advisory lock makes the check and the insert atomic, so parallel sends can't overspend. Failed replies are not counted. Over the limit: 429 `MENTOR_QUOTA_EXCEEDED` with `Retry-After`.
8. **Timeouts and cancellation share one signal**: the client disconnecting and `MENTOR_TIMEOUT_MS` both abort the provider call. A reply left `STREAMING` by a crash is expired to `FAILED` on the next send.
9. **Writing feedback uses the same provider** with a JSON schema and low effort (`AI_FEEDBACK_TIMEOUT_MS`, default 20 s; local models on slow machines may need more), still bounded by the rubric (ADR-006). Usage is logged as `WRITING_FEEDBACK`.

## Consequences

- Swapping or adding a provider touches one file and the config enum; contracts, storage and the UI stay as they are.
- Running Ollama in production means hosting it (a GPU server for good latency); that is part of the hosting decision (A5).
- Ollama can also make embeddings, which Phase 7 (RAG) can use without a paid service.
- Conversations are private to the learner: there are no staff routes to read them.
- Writing feedback still runs inside the submit request; moving it to the worker remains open (ADR-006).
- Usage events hold token counts and latency for cost reporting; no dashboard exists yet.
