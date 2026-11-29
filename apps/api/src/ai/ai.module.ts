import { Global, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { AI_PROVIDER, type AiProvider } from './ai-provider.js';
import { createAnthropicProvider } from './anthropic-provider.js';
import { MockAiProvider } from './mock-ai-provider.js';
import { createOllamaProvider } from './ollama-provider.js';
import { createEmbeddingProvider, EMBEDDING_PROVIDER } from '../rag/embeddings.js';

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

/** The configured AI provider (mentor, writing feedback) and embedding provider (retrieval). */
@Global()
@Module({
  providers: [
    { provide: AI_PROVIDER, inject: [APP_CONFIG], useFactory: createAiProvider },
    {
      provide: EMBEDDING_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createEmbeddingProvider(config),
    },
  ],
  exports: [AI_PROVIDER, EMBEDDING_PROVIDER],
})
export class AiModule {}
