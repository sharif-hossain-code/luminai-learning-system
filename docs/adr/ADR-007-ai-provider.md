# ADR-007: One AI provider interface, a mock by default, Claude as the first production adapter

- Status: Accepted (provider choice pending product-owner confirmation, see A6)
- Date: 2026-11-28

## Context

Phase 6 adds a text AI mentor: private conversations, replies streamed as they are written, a daily allowance, timeouts and cancellation. Phase 5 left the feedback on written quiz answers on a built-in mock until a provider was chosen. Requirements §14 ask for a provider abstraction, a mock provider and one production adapter. The provider must be swappable, and no prompt, reply or key may leak into logs or errors.

## Decisions

1. **One interface for every AI call** (`apps/api/src/ai/ai-provider.ts`). `AiProvider.streamChat(input, signal)` yields text, usage and a stop reason; `completeChat` collects it for non-streaming callers. Optional capabilities (`supports('embeddings')`) leave room for RAG (Phase 7) and speech (Phase 8). Providers throw `AiProviderError` with a kind (`unavailable`, `timeout`, `cancelled`, `refused`, `invalid_request`, `rate_limited`); provider messages never reach learners or logs.
2. **The mock is the default outside production.** `AI_PROVIDER=mock` gives deterministic, clearly labelled practice replies with no network, plus test directives (`[[mock:fail]]`, `[[mock:fail-midway]]`, `[[mock:slow]]`, `[[mock:empty]]`). Configuration refuses the mock when `NODE_ENV=production`, and refuses a real provider without `AI_API_KEY`.
3. **Claude is the first production adapter** (`anthropic-provider.ts`, `@anthropic-ai/sdk` pinned). It streams with the Messages API, sends a reasoning-effort setting (`AI_EFFORT`), lets the server fall back to another model if the chosen one is overloaded, and asks for structured JSON (a schema) for writing feedback. The default model is `claude-opus-5-5`; `AI_MODEL` overrides it. Recommended because it follows long system instructions and data boundaries well, supports schema-constrained output for rubric feedback, and has one SDK for streaming and structured output. OpenAI or Gemini would be one more adapter behind the same interface.
4. **Prompts are versioned and treat course text as data** (`apps/api/src/mentor/prompt.ts`, `mentor-v1`). Lesson text, titles and learner profile values are escaped and wrapped in tags the instructions describe as reference data, so instructions inside a lesson are ignored. Context is bounded (lesson text 12k characters, outline 4k, history 20 turns / 24k characters).
5. **Replies stream over Server-Sent Events** from `POST /mentor/conversations/{id}/messages`: `message.started`, `message.delta`, `message.completed` or `message.failed`, then `usage.updated`. The web proxy passes event streams through unbuffered. The assistant message is stored as `STREAMING` first and finished as `COMPLETED`, `FAILED` or `CANCELLED`, keeping any partial text.
6. **Each send carries a client `requestId`**, unique per conversation. Resending a completed request replays the stored reply; a failed or cancelled one is regenerated in place; one still streaming gets 409 `MESSAGE_IN_PROGRESS`. Reusing an id with different text is 409. Messages are never duplicated.
7. **The daily allowance is a rolling 24 hours** counted from an `ai_usage_events` ledger (no content, kept when conversations are deleted). A per-learner advisory lock makes the check and the insert atomic, so parallel sends can't overspend. Failed replies are not counted. Over the limit: 429 `MENTOR_QUOTA_EXCEEDED` with `Retry-After`.
8. **Timeouts and cancellation share one signal**: the client disconnecting and `MENTOR_TIMEOUT_MS` both abort the provider call. A reply left `STREAMING` by a crash is expired to `FAILED` on the next send.
9. **Writing feedback uses the same provider** with a JSON schema and low effort (20 s timeout), still bounded by the rubric (ADR-006). Usage is logged as `WRITING_FEEDBACK`.

## Consequences

- Swapping or adding a provider touches one file and the config enum; contracts, storage and the UI stay as they are.
- Conversations are private to the learner: there are no staff routes to read them.
- Writing feedback still runs inside the submit request; moving it to the worker remains open (ADR-006).
- Usage events hold token counts and latency for cost reporting; no dashboard exists yet.
