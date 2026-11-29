import type { AppConfig } from '../config/env.schema.js';
import { AiProviderError } from '../ai/ai-provider.js';
import { OLLAMA_DEFAULT_URL, toOllamaError } from '../ai/ollama-provider.js';

/**
 * Embeddings for course retrieval (requirements §6.4, §6.5; ADR-008).
 *
 * The same provider and model embed course chunks and learner questions. Its
 * `key` is stored on every index, so changing the model marks old indexes out of
 * date instead of comparing vectors from different models.
 */
export interface EmbeddingProvider {
  /** "provider:model", stored with each index. */
  readonly key: string;
  /** Cosine similarity below which a passage doesn't count as relevant. */
  readonly minSimilarity: number;
  embed(texts: string[], kind: 'document' | 'query', signal: AbortSignal): Promise<number[][]>;
}

export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');

/** Free, small and good at retrieval; `ollama pull nomic-embed-text` (about 270 MB). */
export const OLLAMA_DEFAULT_EMBEDDING_MODEL = 'nomic-embed-text';

// ---------- Mock: feature-hashing embeddings ----------

const STOPWORDS = new Set(
  (
    'a an and are as at be but by can do does for from how i if in into is it its me my of on or ' +
    'so that the their them then there these this to was we what when where which who why will ' +
    'with you your should would could about after before more most some than too very just'
  ).split(' '),
);

/** Lower-case word stems without stopwords (a light suffix strip, not a real stemmer). */
export function terms(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .match(/[a-z0-9]+/g) ?? []
  )
    .filter((word) => !STOPWORDS.has(word) && word.length > 1)
    .map((word) =>
      word.length > 5
        ? word.replace(/(ings|ing|ed|es|ly|s)$/, '')
        : word.length > 3
          ? word.replace(/s$/, '')
          : word,
    );
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function normalize(vector: number[]): number[] {
  const length = Math.hypot(...vector);
  return length ? vector.map((value) => value / length) : vector;
}

/**
 * A deterministic, dependency-free embedding for development and tests: words and
 * word pairs hashed into a fixed vector (the "hashing trick"). It captures shared
 * vocabulary, not meaning, which is enough to test the pipeline and the evaluation
 * harness without a model. Never used in production (config refuses it).
 */
export class HashingEmbeddings implements EmbeddingProvider {
  readonly key: string;
  readonly minSimilarity: number;

  constructor(
    readonly dimensions = 384,
    minSimilarity?: number,
  ) {
    this.key = `mock:hashing-v1-${dimensions}`;
    this.minSimilarity = minSimilarity ?? 0.12;
  }

  embed(texts: string[], _kind: 'document' | 'query', signal: AbortSignal): Promise<number[][]> {
    if (signal.aborted) return Promise.reject(new AiProviderError('cancelled', 'mock: aborted'));
    return Promise.resolve(texts.map((text) => this.vector(text)));
  }

  private vector(text: string): number[] {
    const vector = new Array<number>(this.dimensions).fill(0);
    const words = terms(text);
    const add = (feature: string, weight: number) => {
      const hash = fnv1a(feature);
      vector[hash % this.dimensions]! += hash & 0x80000000 ? -weight : weight;
    };
    words.forEach((word, index) => {
      add(word, 1);
      const next = words[index + 1];
      if (next) add(`${word} ${next}`, 0.5);
    });
    return normalize(vector.map((value) => Math.sign(value) * Math.log1p(Math.abs(value))));
  }
}

// ---------- Ollama ----------

type Fetch = typeof fetch;

/** Task prefixes some open embedding models are trained with. */
function prefixed(model: string, kind: 'document' | 'query', text: string): string {
  if (model.startsWith('nomic-embed')) {
    return `${kind === 'query' ? 'search_query' : 'search_document'}: ${text}`;
  }
  if (model.startsWith('mxbai-embed') && kind === 'query') {
    return `Represent this sentence for searching relevant passages: ${text}`;
  }
  return text;
}

/** Ollama's `/api/embed` (https://ollama.com). Batches requests; errors carry no payloads. */
export class OllamaEmbeddings implements EmbeddingProvider {
  readonly key: string;
  readonly minSimilarity: number;

  constructor(
    private readonly baseUrl: string,
    readonly model: string,
    private readonly apiKey: string | undefined,
    minSimilarity: number | undefined,
    private readonly fetchImpl: Fetch = fetch,
    private readonly batchSize = 16,
  ) {
    this.key = `ollama:${model}`;
    this.minSimilarity = minSimilarity ?? 0.5;
  }

  async embed(
    texts: string[],
    kind: 'document' | 'query',
    signal: AbortSignal,
  ): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize).map((t) => prefixed(this.model, kind, t));
      out.push(...(await this.request(batch, signal)));
    }
    return out;
  }

  private async request(input: string[], signal: AbortSignal): Promise<number[][]> {
    let response: Response;
    try {
      response = await this.fetchImpl(new URL('/api/embed', this.baseUrl), {
        method: 'POST',
        signal,
        headers: {
          'content-type': 'application/json',
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({ model: this.model, input, truncate: true }),
      });
    } catch (error) {
      throw toOllamaError(error, signal);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 404) {
        throw new AiProviderError(
          'configuration',
          'ollama: embedding model not found; run `ollama pull <AI_EMBEDDING_MODEL>` (404)',
        );
      }
      throw new AiProviderError('unavailable', `ollama: embed failed (${response.status})`);
    }
    let body: { embeddings?: unknown };
    try {
      body = (await response.json()) as { embeddings?: unknown };
    } catch (error) {
      throw toOllamaError(error, signal);
    }
    const vectors = body.embeddings;
    const valid =
      Array.isArray(vectors) &&
      vectors.length === input.length &&
      vectors.every(
        (v) =>
          Array.isArray(v) &&
          v.length > 0 &&
          v.length === (vectors[0] as unknown[]).length &&
          v.every((n) => typeof n === 'number' && Number.isFinite(n)),
      );
    if (!valid) throw new AiProviderError('unavailable', 'ollama: unexpected embed response');
    return vectors as number[][];
  }
}

/** The configured embedding provider, or null for full-text search only. */
export function createEmbeddingProvider(
  config: AppConfig,
  fetchImpl?: Fetch,
): EmbeddingProvider | null {
  const choice =
    config.AI_EMBEDDING_PROVIDER ??
    (config.AI_PROVIDER === 'anthropic' ? 'none' : config.AI_PROVIDER);
  switch (choice) {
    case 'none':
      return null;
    case 'mock':
      return new HashingEmbeddings(384, config.RAG_MIN_SIMILARITY);
    case 'ollama':
      return new OllamaEmbeddings(
        config.AI_BASE_URL ?? OLLAMA_DEFAULT_URL,
        config.AI_EMBEDDING_MODEL ?? OLLAMA_DEFAULT_EMBEDDING_MODEL,
        config.AI_API_KEY,
        config.RAG_MIN_SIMILARITY,
        fetchImpl,
      );
  }
}

/** pgvector's text form, e.g. "[0.1,0.2]". Only finite numbers are written. */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.map((n) => (Number.isFinite(n) ? n : 0)).join(',')}]`;
}
