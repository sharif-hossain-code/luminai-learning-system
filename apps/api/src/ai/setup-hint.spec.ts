import { describe, expect, it } from 'vitest';
import { AiProviderError } from './ai-provider.js';
import { aiSetupHint } from './setup-hint.js';

const ollama = {
  NODE_ENV: 'development',
  AI_PROVIDER: 'ollama',
  AI_MODEL: 'llama3.2',
  AI_BASE_URL: undefined,
  MENTOR_TIMEOUT_MS: 60_000,
} as const;

describe('aiSetupHint', () => {
  it('says how to fix a local Ollama setup', () => {
    const down = new AiProviderError(
      'unavailable',
      'ollama: cannot reach the server; is Ollama running at AI_BASE_URL?',
    );
    expect(aiSetupHint(down, ollama)).toContain('http://localhost:11434');
    expect(aiSetupHint(new AiProviderError('configuration', 'x'), ollama)).toContain(
      'ollama pull llama3.2',
    );
    expect(aiSetupHint(new AiProviderError('timeout', 'x'), ollama)).toContain('MENTOR_TIMEOUT_MS');
    expect(
      aiSetupHint(new AiProviderError('unavailable', 'ollama: server error (500)'), ollama),
    ).toContain('ollama run llama3.2');
  });

  it('gives nothing in production, for cancellations or for the mock provider', () => {
    const down = new AiProviderError('unavailable', 'ollama: cannot reach the server');
    expect(aiSetupHint(down, { ...ollama, NODE_ENV: 'production' })).toBeUndefined();
    expect(aiSetupHint(new AiProviderError('cancelled', 'x'), ollama)).toBeUndefined();
    expect(aiSetupHint(down, { ...ollama, AI_PROVIDER: 'mock' })).toBeUndefined();
  });

  it('never repeats the provider error text', () => {
    const error = new AiProviderError('unavailable', 'ollama: server error secret-detail');
    expect(aiSetupHint(error, ollama)).not.toContain('secret-detail');
  });
});
