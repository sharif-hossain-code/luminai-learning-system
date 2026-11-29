import { Global, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { AI_PROVIDER, type AiProvider } from './ai-provider.js';
import { createAnthropicProvider } from './anthropic-provider.js';
import { MockAiProvider } from './mock-ai-provider.js';
import { createOllamaProvider } from './ollama-provider.js';

export function createAiProvider(config: AppConfig): AiProvider {
  switch (config.AI_PROVIDER) {
    case 'anthropic':
      return createAnthropicProvider(config);
    case 'ollama':
      return createOllamaProvider(config);
    case 'mock':
      return new MockAiProvider(config.NODE_ENV === 'test' ? 0 : 15);
  }
}

/** The configured AI provider, shared by the mentor and writing feedback (ADR-007). */
@Global()
@Module({
  providers: [{ provide: AI_PROVIDER, inject: [APP_CONFIG], useFactory: createAiProvider }],
  exports: [AI_PROVIDER],
})
export class AiModule {}
