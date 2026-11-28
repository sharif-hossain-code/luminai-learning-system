import type { AppConfig } from '../config/env.schema.js';
import {
  AiProviderError,
  type AiCapability,
  type AiProvider,
  type ChatChunk,
  type ChatInput,
} from './ai-provider.js';

/** A small open model that runs on an ordinary PC (about 2 GB). */
export const OLLAMA_DEFAULT_MODEL = 'llama3.2';
export const OLLAMA_DEFAULT_URL = 'http://localhost:11434';

/** One line of Ollama's streamed `/api/chat` response (newline-delimited JSON). */
interface OllamaLine {
  message?: { content?: string };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

type Fetch = typeof fetch;

/**
 * Free, open-source models served by Ollama (https://ollama.com), locally or on
 * your own server (ADR-007). Uses the native `/api/chat` stream. JSON output
 * passes the schema as `format`; callers still validate it. Ollama has no
 * effort setting, so `effort` is ignored.
 *
 * Errors are mapped to AiProviderError kinds with fixed messages: the server's
 * error text and the request body never leave this file.
 */
export class OllamaProvider implements AiProvider {
  readonly name = 'ollama';

  constructor(
    private readonly baseUrl: string,
    readonly model: string,
    private readonly apiKey: string | undefined,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  supports(capability: AiCapability): boolean {
    // Ollama can embed too (Phase 7 adds createEmbeddings).
    return capability === 'chat';
  }

  async *streamChat(input: ChatInput, signal: AbortSignal): AsyncIterable<ChatChunk> {
    let response: Response;
    try {
      response = await this.fetchImpl(new URL('/api/chat', this.baseUrl), {
        method: 'POST',
        signal,
        headers: {
          'content-type': 'application/json',
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          stream: true,
          messages: [{ role: 'system', content: input.system }, ...input.messages],
          options: { num_predict: input.maxOutputTokens },
          ...(input.jsonSchema ? { format: input.jsonSchema.schema } : {}),
        }),
      });
    } catch (error) {
      throw toOllamaError(error, signal);
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      throw statusError(response.status);
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    try {
      for await (const bytes of response.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(bytes, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          const chunks = parseLine(line);
          for (const chunk of chunks) yield chunk;
          if (chunks.some((chunk) => chunk.type === 'stop')) finished = true;
        }
      }
      const rest = buffer.trim();
      if (rest) {
        for (const chunk of parseLine(rest)) {
          if (chunk.type === 'stop') finished = true;
          yield chunk;
        }
      }
    } catch (error) {
      throw toOllamaError(error, signal);
    }
    if (!finished) {
      if (signal.aborted) throw new AiProviderError('cancelled', 'ollama: request aborted');
      throw new AiProviderError('unavailable', 'ollama: stream ended early');
    }
  }
}

function parseLine(line: string): ChatChunk[] {
  let data: OllamaLine;
  try {
    data = JSON.parse(line) as OllamaLine;
  } catch {
    throw new AiProviderError('unavailable', 'ollama: unreadable stream');
  }
  if (data.error) throw new AiProviderError('unavailable', 'ollama: server reported an error');
  const chunks: ChatChunk[] = [];
  const text = data.message?.content;
  if (text) chunks.push({ type: 'text', text });
  if (data.done) {
    chunks.push({
      type: 'usage',
      inputTokens: data.prompt_eval_count ?? 0,
      outputTokens: data.eval_count ?? 0,
    });
    chunks.push({
      type: 'stop',
      reason:
        data.done_reason === 'length'
          ? 'max_tokens'
          : data.done_reason === 'stop' || !data.done_reason
            ? 'end'
            : 'other',
    });
  }
  return chunks;
}

function statusError(status: number): AiProviderError {
  if (status === 404) {
    return new AiProviderError(
      'configuration',
      'ollama: model not found; run `ollama pull <AI_MODEL>` (404)',
    );
  }
  if (status === 401 || status === 403) {
    return new AiProviderError('configuration', `ollama: check AI_API_KEY (${status})`);
  }
  if (status === 429) return new AiProviderError('rate_limited', 'ollama: rate limited (429)');
  return new AiProviderError('unavailable', `ollama: server error (${status})`);
}

export function toOllamaError(error: unknown, signal?: AbortSignal): AiProviderError {
  if (error instanceof AiProviderError) return error;
  if (signal?.aborted) {
    const reason: unknown = signal.reason;
    return reason instanceof DOMException && reason.name === 'TimeoutError'
      ? new AiProviderError('timeout', 'ollama: request timed out')
      : new AiProviderError('cancelled', 'ollama: request aborted');
  }
  // fetch() rejects with a TypeError when nothing listens at AI_BASE_URL.
  return new AiProviderError(
    'unavailable',
    'ollama: cannot reach the server; is Ollama running at AI_BASE_URL?',
  );
}

export function createOllamaProvider(config: AppConfig, fetchImpl?: Fetch): OllamaProvider {
  return new OllamaProvider(
    config.AI_BASE_URL ?? OLLAMA_DEFAULT_URL,
    config.AI_MODEL ?? OLLAMA_DEFAULT_MODEL,
    config.AI_API_KEY,
    fetchImpl,
  );
}
