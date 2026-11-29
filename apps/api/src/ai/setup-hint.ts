import type { AppConfig } from '../config/env.schema.js';
import { AiProviderError } from './ai-provider.js';
import { OLLAMA_DEFAULT_MODEL, OLLAMA_DEFAULT_URL } from './ollama-provider.js';

type HintConfig = Pick<
  AppConfig,
  'NODE_ENV' | 'AI_PROVIDER' | 'AI_MODEL' | 'AI_BASE_URL' | 'MENTOR_TIMEOUT_MS'
>;

/**
 * A short "how to fix it" note for a failed AI call, shown to learners only
 * outside production so whoever runs the app locally sees why the mentor is
 * silent without reading the API log. Built from configuration only: it never
 * contains provider payloads, prompts or learner text. Undefined in production.
 */
export function aiSetupHint(error: unknown, config: HintConfig): string | undefined {
  if (config.NODE_ENV === 'production') return undefined;

  if (config.AI_PROVIDER === 'ollama') {
    const model = config.AI_MODEL ?? OLLAMA_DEFAULT_MODEL;
    const url = config.AI_BASE_URL ?? OLLAMA_DEFAULT_URL;
    if (error instanceof AiProviderError && error.kind === 'configuration') {
      return `Local setup: Ollama doesn't have the model "${model}". Run "ollama pull ${model}", or set AI_MODEL in .env to a model you have ("ollama list"), then restart pnpm dev.`;
    }
    if (error instanceof AiProviderError && error.kind === 'timeout') {
      return `Local setup: the model "${model}" took longer than ${Math.round(config.MENTOR_TIMEOUT_MS / 1000)} seconds. The first reply after starting Ollama is slow while the model loads, so try again. On a slow PC, raise MENTOR_TIMEOUT_MS in .env.`;
    }
    if (error instanceof AiProviderError && error.message.includes('cannot reach')) {
      return `Local setup: nothing answered at ${url}. Start the Ollama app (or run "ollama serve"), check that "ollama run ${model}" works, then try again.`;
    }
    if (error instanceof AiProviderError && error.kind === 'unavailable') {
      return `Local setup: Ollama answered with an error. Check that "ollama run ${model}" works in a terminal, then try again.`;
    }
    return undefined;
  }

  if (
    config.AI_PROVIDER === 'anthropic' &&
    error instanceof AiProviderError &&
    error.kind === 'configuration'
  ) {
    return 'Local setup: Claude rejected the request. Check AI_API_KEY and AI_MODEL in .env.';
  }
  return undefined;
}
