import Anthropic from '@anthropic-ai/sdk';
import type { AppConfig } from '../config/env.schema.js';
import {
  AiProviderError,
  type AiCapability,
  type AiProvider,
  type ChatChunk,
  type ChatInput,
} from './ai-provider.js';

export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';

/**
 * Claude, through the official Anthropic SDK (ADR-007). Streams text from the
 * Messages API. Server-side fallbacks are on, so a request a safety classifier
 * declines is retried on a suitable model in the same call. JSON output uses
 * structured outputs; callers still validate it.
 *
 * Errors are mapped to AiProviderError kinds with fixed messages: the SDK's
 * error text and the request body never leave this file.
 */
export class AnthropicProvider implements AiProvider {
  readonly name = 'anthropic';

  constructor(
    private readonly client: Anthropic,
    readonly model: string,
    private readonly effort: 'low' | 'medium' | 'high',
  ) {}

  supports(capability: AiCapability): boolean {
    // Claude has no embeddings or speech endpoints; Phase 7/8 add separate adapters.
    return capability === 'chat';
  }

  async *streamChat(input: ChatInput, signal: AbortSignal): AsyncIterable<ChatChunk> {
    let stream;
    try {
      stream = this.client.beta.messages.stream(
        {
          model: this.model,
          max_tokens: input.maxOutputTokens,
          system: input.system,
          messages: input.messages,
          output_config: {
            effort: input.effort ?? this.effort,
            ...(input.jsonSchema
              ? { format: { type: 'json_schema', schema: input.jsonSchema.schema } }
              : {}),
          },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        },
        { signal, maxRetries: 1 },
      );
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          yield { type: 'text', text: event.delta.text };
        }
      }
      const message = await stream.finalMessage();
      yield {
        type: 'usage',
        inputTokens:
          message.usage.input_tokens +
          (message.usage.cache_read_input_tokens ?? 0) +
          (message.usage.cache_creation_input_tokens ?? 0),
        outputTokens: message.usage.output_tokens,
      };
      const reason = message.stop_reason;
      yield {
        type: 'stop',
        reason:
          reason === 'end_turn' || reason === 'stop_sequence'
            ? 'end'
            : reason === 'max_tokens'
              ? 'max_tokens'
              : reason === 'refusal'
                ? 'refusal'
                : 'other',
      };
    } catch (error) {
      throw toProviderError(error, signal);
    }
  }
}

export function toProviderError(error: unknown, signal?: AbortSignal): AiProviderError {
  if (error instanceof AiProviderError) return error;
  if (signal?.aborted || error instanceof Anthropic.APIUserAbortError) {
    return new AiProviderError('cancelled', 'anthropic: request aborted');
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiProviderError('timeout', 'anthropic: request timed out');
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AiProviderError('rate_limited', 'anthropic: rate limited (429)');
  }
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.NotFoundError
  ) {
    return new AiProviderError(
      'configuration',
      `anthropic: check AI_API_KEY and AI_MODEL (${error.status})`,
    );
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new AiProviderError('unavailable', 'anthropic: request rejected (400)');
  }
  if (error instanceof Anthropic.APIError) {
    return new AiProviderError(
      'unavailable',
      `anthropic: API error (${error.status ?? 'network'})`,
    );
  }
  return new AiProviderError('unavailable', 'anthropic: unexpected error');
}

export function createAnthropicProvider(config: AppConfig): AnthropicProvider {
  if (!config.AI_API_KEY) {
    throw new AiProviderError('configuration', 'AI_API_KEY is required for AI_PROVIDER=anthropic');
  }
  const client = new Anthropic({ apiKey: config.AI_API_KEY });
  return new AnthropicProvider(
    client,
    config.AI_MODEL ?? ANTHROPIC_DEFAULT_MODEL,
    config.AI_EFFORT,
  );
}
