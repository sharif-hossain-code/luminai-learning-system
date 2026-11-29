/* eslint-disable @typescript-eslint/require-await -- fake fetch functions are async like the real one */
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/env.schema.js';
import { AiProviderError } from '../ai/ai-provider.js';
import {
  createEmbeddingProvider,
  HashingEmbeddings,
  OllamaEmbeddings,
  terms,
  toVectorLiteral,
} from './embeddings.js';

const cosine = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);
const signal = () => new AbortController().signal;

describe('HashingEmbeddings (mock)', () => {
  it('is deterministic and unit length, and similar texts score higher', async () => {
    const e = new HashingEmbeddings();
    const [a, b, c, again] = await e.embed(
      [
        'Pause for two seconds after an important sentence',
        'How long should I pause after a sentence?',
        'Negotiation interests and positions',
        'Pause for two seconds after an important sentence',
      ],
      'document',
      signal(),
    );
    expect(a).toEqual(again);
    expect(a).toHaveLength(384);
    expect(cosine(a!, a!)).toBeCloseTo(1, 5);
    expect(cosine(a!, b!)).toBeGreaterThan(cosine(a!, c!));
  });

  it('drops stopwords and strips simple suffixes', () => {
    expect(terms('The pauses are pausing')).toEqual(['paus', 'paus']);
  });
});

describe('OllamaEmbeddings', () => {
  type Call = { url: string; body: { model: string; input: string[] } };
  const fake = (
    calls: Call[],
    respond: (input: string[]) => Response = (input) =>
      Response.json({ embeddings: input.map(() => [0.1, 0.2]) }),
  ) =>
    (async (url: URL, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Call['body'];
      calls.push({ url: String(url), body });
      return respond(body.input);
    }) as typeof fetch;

  it('batches requests and adds the task prefixes nomic-embed-text expects', async () => {
    const calls: Call[] = [];
    const e = new OllamaEmbeddings(
      'http://ollama:11434',
      'nomic-embed-text',
      undefined,
      undefined,
      fake(calls),
      2,
    );
    const vectors = await e.embed(['a', 'b', 'c'], 'document', signal());
    expect(vectors).toHaveLength(3);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe('http://ollama:11434/api/embed');
    expect(calls[0]!.body).toMatchObject({
      model: 'nomic-embed-text',
      input: ['search_document: a', 'search_document: b'],
    });
    await e.embed(['q'], 'query', signal());
    expect(calls[2]!.body.input).toEqual(['search_query: q']);
    expect(e.key).toBe('ollama:nomic-embed-text');
    expect(e.minSimilarity).toBe(0.5);
  });

  it('maps a missing model and bad responses to safe errors', async () => {
    const missing = new OllamaEmbeddings(
      'http://x',
      'm',
      undefined,
      undefined,
      fake([], () => new Response('model "m" not found, secret details', { status: 404 })),
    );
    const error = await missing.embed(['a'], 'query', signal()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).kind).toBe('configuration');
    expect((error as Error).message).not.toContain('secret');

    const wrongCount = new OllamaEmbeddings(
      'http://x',
      'm',
      undefined,
      undefined,
      fake([], () => Response.json({ embeddings: [[1], [2]] })),
    );
    await expect(wrongCount.embed(['a'], 'query', signal())).rejects.toMatchObject({
      kind: 'unavailable',
    });

    const notNumbers = new OllamaEmbeddings(
      'http://x',
      'm',
      undefined,
      undefined,
      fake([], () => Response.json({ embeddings: [['x']] })),
    );
    await expect(notNumbers.embed(['a'], 'query', signal())).rejects.toMatchObject({
      kind: 'unavailable',
    });
  });

  it('reports an unreachable server as unavailable', async () => {
    const down = new OllamaEmbeddings('http://x', 'm', undefined, undefined, async () => {
      throw new TypeError('fetch failed');
    });
    await expect(down.embed(['a'], 'query', signal())).rejects.toMatchObject({
      kind: 'unavailable',
    });
  });
});

describe('createEmbeddingProvider', () => {
  const base = {
    WEB_URL: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    SESSION_SECRET: 'x'.repeat(40),
    SMTP_URL: 'smtp://localhost:1025',
  };
  it('follows the AI provider unless told otherwise', () => {
    expect(createEmbeddingProvider(loadConfig({ ...base, AI_PROVIDER: 'mock' }))?.key).toMatch(
      /^mock:/,
    );
    expect(createEmbeddingProvider(loadConfig({ ...base, AI_PROVIDER: 'ollama' }))?.key).toBe(
      'ollama:nomic-embed-text',
    );
    expect(
      createEmbeddingProvider(loadConfig({ ...base, AI_PROVIDER: 'anthropic', AI_API_KEY: 'k' })),
    ).toBeNull();
    expect(
      createEmbeddingProvider(
        loadConfig({ ...base, AI_PROVIDER: 'ollama', AI_EMBEDDING_PROVIDER: 'none' }),
      ),
    ).toBeNull();
    expect(
      createEmbeddingProvider(
        loadConfig({
          ...base,
          AI_PROVIDER: 'ollama',
          AI_EMBEDDING_MODEL: 'mxbai-embed-large',
          RAG_MIN_SIMILARITY: '0.6',
        }),
      ),
    ).toMatchObject({ key: 'ollama:mxbai-embed-large', minSimilarity: 0.6 });
  });

  it('refuses mock embeddings in production', () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        WEB_URL: 'https://x.test',
        AI_PROVIDER: 'ollama',
        AI_EMBEDDING_PROVIDER: 'mock',
      }),
    ).toThrow(/AI_EMBEDDING_PROVIDER/);
  });
});

describe('toVectorLiteral', () => {
  it('writes pgvector text and never NaN', () => {
    expect(toVectorLiteral([0.5, -1, Number.NaN])).toBe('[0.5,-1,0]');
  });
});
