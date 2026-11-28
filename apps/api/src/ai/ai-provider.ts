/**
 * The vendor-neutral AI provider interface (requirements §6.4, ADR-007).
 *
 * Only text chat is required. Embeddings (Phase 7) and speech (Phase 8) are
 * optional capabilities: check `supports()` before calling them, because a
 * provider that lacks one throws an AiProviderError of kind "unsupported".
 */

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatInput {
  /** Trusted instructions. Untrusted text (learner input, course material) never goes here unwrapped. */
  system: string;
  messages: ChatTurn[];
  maxOutputTokens: number;
  /** Overrides the configured effort for this request (e.g. "low" for quick structured tasks). */
  effort?: 'low' | 'medium' | 'high';
  /**
   * Ask for JSON matching this schema (structured output). Callers must still
   * validate what comes back: it is untrusted.
   */
  jsonSchema?: { name: string; schema: Record<string, unknown> };
}

export type ChatChunk =
  | { type: 'text'; text: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'stop'; reason: 'end' | 'max_tokens' | 'refusal' | 'other' };

export type AiCapability = 'chat' | 'embeddings' | 'transcription' | 'speech';

export interface AiProvider {
  /** Short provider id stored with messages and usage ("mock", "anthropic"). */
  readonly name: string;
  /** Model id stored with messages and usage. */
  readonly model: string;
  supports(capability: AiCapability): boolean;
  /** Streams a reply. Must stop promptly and throw kind "cancelled" when `signal` aborts. */
  streamChat(input: ChatInput, signal: AbortSignal): AsyncIterable<ChatChunk>;
  createEmbeddings?(texts: string[], signal: AbortSignal): Promise<number[][]>;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');

export type AiErrorKind =
  | 'cancelled'
  | 'timeout'
  | 'rate_limited'
  | 'unavailable'
  | 'refused'
  | 'unsupported'
  | 'configuration';

/**
 * The only error a provider adapter may throw. Its message is for server logs
 * and must never contain prompts, learner text or the provider's raw payload;
 * clients only ever see a safe message chosen by the caller from `kind`.
 */
export class AiProviderError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}

/** Runs a chat to the end and returns its text and usage (for non-streaming callers). */
export async function completeChat(
  provider: AiProvider,
  input: ChatInput,
  signal: AbortSignal,
): Promise<{ text: string; inputTokens: number; outputTokens: number; stop: string }> {
  let text = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let stop = 'end';
  for await (const chunk of provider.streamChat(input, signal)) {
    if (chunk.type === 'text') text += chunk.text;
    else if (chunk.type === 'usage') ({ inputTokens, outputTokens } = chunk);
    else stop = chunk.reason;
  }
  return { text, inputTokens, outputTokens, stop };
}

/** Rough token estimate (about 4 characters per token) when a provider reports no usage. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);
