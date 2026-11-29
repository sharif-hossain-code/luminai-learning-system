import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug'] as const;

const postgresUrl = z.url({
  protocol: /^postgres(ql)?$/,
  error: 'must be a postgresql:// connection URL',
});
const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const redisUrl = z.url({ protocol: /^rediss?$/, error: 'must be a redis:// or rediss:// URL' });

/**
 * Every environment variable the API reads, validated once at startup.
 * Add new variables here (and to .env.example) rather than reading process.env elsewhere.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    WEB_URL: z.url({
      protocol: /^https?$/,
      error: 'must be an http(s) origin, e.g. http://localhost:3000',
    }),
    DATABASE_URL: postgresUrl,
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    REDIS_URL: redisUrl,
    SESSION_SECRET: z.string().min(32, 'must be at least 32 characters'),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    HEALTH_CHECK_TIMEOUT_MS: z.coerce.number().int().min(100).max(10_000).default(1500),

    // --- Identity ---
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    EMAIL_VERIFICATION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(10).max(240).default(60),
    /** Version of the terms/privacy notice new accounts accept. */
    TERMS_VERSION: z.string().min(1).max(32).default('2026-11-draft'),
    /** Which upstream proxies may set X-Forwarded-For: "loopback", a CIDR list, or "false". */
    TRUST_PROXY: z.string().default('loopback'),
    RATE_LIMIT_ENABLED: booleanString.default(true),

    // --- Email ---
    /** smtp: send through SMTP_URL. memory: keep in-process (tests only). */
    EMAIL_TRANSPORT: z.enum(['smtp', 'memory']).default('smtp'),
    SMTP_URL: z
      .url({ protocol: /^smtps?$/, error: 'must be an smtp:// or smtps:// URL' })
      .optional(),
    EMAIL_FROM: z.string().min(3).default('Luminai <no-reply@luminai.local>'),

    // --- Background jobs ---
    /** queue: hand work to the BullMQ worker. inline: run it in-process (tests only). */
    JOBS_MODE: z.enum(['queue', 'inline']).default('queue'),

    // --- AI (ADR-007) ---
    /**
     * mock: the built-in deterministic provider (development and tests only).
     * ollama: free open-source models served by Ollama. anthropic: Claude.
     */
    AI_PROVIDER: z.enum(['mock', 'ollama', 'anthropic']).default('mock'),
    /** Where the Ollama server listens (default http://localhost:11434). */
    AI_BASE_URL: z.preprocess((value) => (value === '' ? undefined : value), z.url().optional()),
    /** The provider's API key (required for anthropic, optional for ollama). Never logged. */
    AI_API_KEY: z.preprocess((value) => (value === '' ? undefined : value), z.string().optional()),
    /** Model for mentor replies and writing feedback; the adapter has a default. */
    AI_MODEL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().max(100).optional(),
    ),
    /** How much effort the model spends per reply (cost and latency against depth). */
    AI_EFFORT: z.enum(['low', 'medium', 'high']).default('medium'),
    /** Learner mentor messages allowed in a rolling 24 hours. */
    MENTOR_DAILY_MESSAGE_LIMIT: z.coerce.number().int().min(1).max(10_000).default(50),
    MENTOR_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(64).max(8_192).default(1_024),
    /** A reply that takes longer than this is stopped and marked failed. */
    MENTOR_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(60_000),
    /** Time allowed for AI feedback on each written answer, inside the submit request. */
    AI_FEEDBACK_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(20_000),

    // --- Course retrieval (Phase 7, ADR-008) ---
    /**
     * Who embeds course text and questions. Defaults to the AI provider when it can
     * (ollama, mock); "none" uses full-text search only (e.g. with anthropic).
     */
    AI_EMBEDDING_PROVIDER: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.enum(['ollama', 'mock', 'none']).optional(),
    ),
    /** Embedding model for Ollama (pull it with `ollama pull <model>`). */
    AI_EMBEDDING_MODEL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().max(100).optional(),
    ),
    /** Course passages given to the mentor per reply. */
    RAG_TOP_K: z.coerce.number().int().min(1).max(10).default(4),
    /** Lowest cosine similarity that counts as relevant; the embedding provider has a default. */
    RAG_MIN_SIMILARITY: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.coerce.number().min(0).max(1).optional(),
    ),
    /** Time allowed to embed a question before falling back to full-text search. */
    RAG_QUERY_TIMEOUT_MS: z.coerce.number().int().min(200).max(60_000).default(8_000),
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_TRANSPORT === 'smtp' && !env.SMTP_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_URL'],
        message: 'is required when EMAIL_TRANSPORT=smtp',
      });
    }
    if (
      env.NODE_ENV === 'production' &&
      (env.EMAIL_TRANSPORT === 'memory' || env.JOBS_MODE === 'inline')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_TRANSPORT'],
        message: 'memory email and inline jobs are for tests only',
      });
    }
    if (env.AI_PROVIDER === 'anthropic' && !env.AI_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_API_KEY'],
        message: `is required when AI_PROVIDER=${env.AI_PROVIDER}`,
      });
    }
    if (env.NODE_ENV === 'production' && env.AI_EMBEDDING_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_EMBEDDING_PROVIDER'],
        message: 'the mock embeddings are for development and tests only',
      });
    }
    if (env.NODE_ENV === 'production' && env.AI_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_PROVIDER'],
        message: 'the mock provider is for development and tests only',
      });
    }
    if (env.NODE_ENV === 'production' && !env.WEB_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['WEB_URL'], message: 'must use https in production' });
    }
  });

export type AppConfig = z.infer<typeof envSchema>;

export class InvalidEnvironmentError extends Error {
  constructor(readonly problems: string[]) {
    super(
      `Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}\n` +
        'Copy .env.example to .env and fill in the missing values.',
    );
    this.name = 'InvalidEnvironmentError';
  }
}

/**
 * Parses and validates environment variables. Error messages name the variable
 * and the rule it broke, but never echo the value, so secrets can't leak into logs.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const name = issue.path.join('.') || '(root)';
      const message =
        issue.code === 'invalid_type' && issue.input === undefined ? 'is required' : issue.message;
      return `${name} ${message}`;
    });
    throw new InvalidEnvironmentError(problems);
  }
  return Object.freeze(result.data);
}
