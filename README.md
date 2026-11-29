# Luminai Learning System

A self-paced learning platform for language, communication and leadership skills, with a private AI mentor for every learner.

The full product requirements are in [`docs/product/master-requirements.md`](docs/product/master-requirements.md). Current progress is in [`docs/implementation-status.md`](docs/implementation-status.md).

## Architecture at a glance

| Path                 | What it is                                                         |
| -------------------- | ------------------------------------------------------------------ |
| `apps/web`           | Next.js 16 web app (App Router, React 19, Tailwind CSS 4)          |
| `apps/api`           | NestJS 12 API on Fastify, a modular monolith under `/api/v1`       |
| `packages/database`  | Prisma 7 schema, migrations, seed and the shared Prisma client     |
| `packages/contracts` | Response shapes shared by web and API (Zod schemas)                |
| `docker-compose.yml` | Local PostgreSQL 17 (with pgvector) and Redis                      |
| `docs/`              | Architecture, ADRs, design tokens, testing, status and assumptions |

See [`docs/architecture/system-overview.md`](docs/architecture/system-overview.md) and the ADRs in [`docs/adr`](docs/adr).

## Prerequisites

- **Node.js 22** (see `.nvmrc`; Node 24 also works)
- **pnpm 10.28+**: run `corepack enable` once and the version in `package.json` is used automatically
- **Docker** with Docker Compose v2 (Docker Desktop on Windows and macOS)
- Git

## First-time setup

```bash
pnpm install
pnpm db:generate              # generate the Prisma database client (needed before migrate, seed and dev)

# Create your local environment file, then replace every CHANGE_ME value.
# Use the same passwords in POSTGRES_PASSWORD/REDIS_PASSWORD and in the URLs.
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env

docker compose up -d          # start PostgreSQL, Redis and Mailpit (local email inbox)
docker compose ps             # all three should show "healthy"

pnpm db:migrate               # apply migrations to the development database
pnpm db:seed                  # create the roles and course categories (safe to re-run)
pnpm seed:demo               # six sample courses for the catalogue (safe to re-run)
```

Run `pnpm db:generate` again whenever you pull changes to `packages/database/prisma/schema.prisma`, then `pnpm db:migrate`.

Generate a session secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Running

```bash
pnpm dev
```

`pnpm dev` starts three processes: the web app, the API and the background worker (which sends emails).

- Web: http://localhost:3000. Create an account at `/sign-up`. The **System status** page shows whether the web app can reach the API.
- Email: verification and password-reset emails land in Mailpit at http://localhost:8025. Nothing leaves your machine.
- API docs: http://localhost:4000/api/v1/openapi.json (OpenAPI 3.1, not served in production).
- AI mentor: http://localhost:3000/mentor and the panel beside each lesson. It uses a free local model through Ollama, or clearly labelled practice replies until Ollama is set up (see "AI provider" below).
- API liveness / readiness: http://localhost:4000/api/v1/health/live and `/health/ready`

The browser only talks to the web app: `/api/v1/*` on port 3000 is proxied to the API (`API_URL`), so the session cookie is first-party. See `docs/security/web-security.md`.

To make yourself an admin locally, sign up, then run `pnpm --filter @luminai/database exec prisma studio` and change your user's role to `ADMIN`.

## AI provider

The AI mentor and the feedback on written quiz answers call an AI model through one provider interface (`apps/api/src/ai`). The project uses a **free, open-source model through [Ollama](https://ollama.com)**, which runs on your own PC. No account or API key is needed.

### Set up Ollama (Windows)

1. Download and install Ollama for Windows from https://ollama.com/download. It runs in the background and listens on `http://localhost:11434`.
2. In PowerShell, download the model once (about 2 GB):

   ```powershell
   ollama pull llama3.2
   ```

3. Check that it answers: `ollama run llama3.2 "Say hello"`.
4. In `.env`, set:

   ```bash
   AI_PROVIDER=ollama
   AI_MODEL=llama3.2
   ```

5. Restart `pnpm dev`, open http://localhost:3000/mentor and ask something.

On macOS or Linux, install from the same page (or `curl -fsSL https://ollama.com/install.sh | sh` on Linux); the other steps are the same.

**Choosing a model.** `llama3.2` (3B) runs on most laptops, even without a graphics card. With 16 GB of memory or a GPU, `qwen2.5:7b` or `llama3.1:8b` give noticeably better answers: `ollama pull qwen2.5:7b`, then set `AI_MODEL=qwen2.5:7b`. Any model from https://ollama.com/library works. On a slow machine the first reply can take a while as the model loads; raise `MENTOR_TIMEOUT_MS` and `AI_FEEDBACK_TIMEOUT_MS` if replies time out.

Without Ollama, `AI_PROVIDER=mock` (the default) gives clearly labelled practice replies, which is enough to work on the interface. Claude (`AI_PROVIDER=anthropic` with `AI_API_KEY`) is also built in if a paid model is ever wanted.

### Settings

| Variable                     | Default                  | Meaning                                                                                              |
| ---------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `AI_PROVIDER`                | `mock`                   | `ollama` (free open-source models), `mock` (practice replies, refused in production) or `anthropic`  |
| `AI_MODEL`                   | provider default         | Ollama: any pulled model, default `llama3.2`. Claude default: `claude-opus-5-5`                      |
| `AI_BASE_URL`                | `http://localhost:11434` | Where Ollama listens, if not on this machine                                                         |
| `AI_API_KEY`                 | (empty)                  | Required for `anthropic`; optional bearer token for an Ollama server behind a proxy. Never commit it |
| `AI_EFFORT`                  | `medium`                 | Claude only: `low`, `medium` or `high`                                                               |
| `MENTOR_DAILY_MESSAGE_LIMIT` | `50`                     | Mentor messages per learner in a rolling 24 hours                                                    |
| `MENTOR_MAX_OUTPUT_TOKENS`   | `1024`                   | Longest mentor reply                                                                                 |
| `MENTOR_TIMEOUT_MS`          | `60000`                  | A reply that takes longer fails with a "try again" message                                           |
| `AI_FEEDBACK_TIMEOUT_MS`     | `20000`                  | Time for AI feedback on each written quiz answer                                                     |

Restart `pnpm dev` after changing them. See `docs/architecture/ai-mentor.md` and `docs/adr/ADR-007-ai-provider.md`.

### Course search for the mentor (answers with sources)

The mentor searches the published lessons of the learner's courses and shows the lessons it used as numbered sources. It needs a small, free embedding model in Ollama (about 270 MB):

```powershell
ollama pull nomic-embed-text
```

Publishing a course indexes it in the background worker (started by `pnpm dev`). To index courses that already exist, such as the demo catalogue, or after changing `AI_EMBEDDING_MODEL`, run:

```powershell
pnpm rag:index
pnpm --filter @luminai/api rag:eval   # optional: how well search finds the right lesson
```

`pnpm seed:demo` already runs `pnpm rag:index` for you after loading the sample courses.

If Ollama or the embedding model isn't available, courses are still searchable by keywords, and the Course studio's "Mentor search" panel says so. Settings: `AI_EMBEDDING_PROVIDER`, `AI_EMBEDDING_MODEL` (default `nomic-embed-text`), `RAG_TOP_K`, `RAG_MIN_SIMILARITY`, `RAG_QUERY_TIMEOUT_MS`. See `docs/architecture/course-retrieval.md` and `docs/adr/ADR-008-course-retrieval.md`.

## Everyday commands

| Command                             | What it does                                                                        |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| `pnpm dev`                          | Run web and API in watch mode                                                       |
| `pnpm build`                        | Build every package and app                                                         |
| `pnpm lint`                         | ESLint everywhere                                                                   |
| `pnpm typecheck`                    | TypeScript in strict mode everywhere                                                |
| `pnpm test`                         | Unit tests                                                                          |
| `pnpm test:integration`             | Integration tests against the test database (`TEST_DATABASE_URL`) and Redis         |
| `pnpm test:e2e`                     | Playwright end-to-end tests on desktop and mobile (run `pnpm build` first)          |
| `pnpm format` / `pnpm format:check` | Prettier                                                                            |
| `pnpm db:generate`                  | Generate the Prisma client (after install and after schema changes)                 |
| `pnpm db:migrate`                   | Create and apply a migration after editing `packages/database/prisma/schema.prisma` |
| `pnpm db:migrate:deploy`            | Apply committed migrations without creating new ones (CI and deployments)           |
| `pnpm db:seed`                      | Seed reference data (roles, course categories)                                      |
| `pnpm seed:demo`                    | Publish the sample course catalogue and index it for the mentor (development only)  |
| `pnpm rag:index`                    | Index published courses for the mentor's course search                              |

Before the first `pnpm test:e2e`, install the browser once: `pnpm --filter @luminai/web exec playwright install chromium`. The suite starts its own API (port 4100, against `TEST_DATABASE_URL`), a test mail sink and the web app (port 3100), so don't run it at the same time as `pnpm test:integration`. It also loads the sample catalogue into the test database. To use a browser that is already installed, set `PLAYWRIGHT_CHANNEL=chrome` or `PLAYWRIGHT_EXECUTABLE_PATH=/path/to/chromium`.

## Troubleshooting

| Problem                                                                      | Fix                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Cannot find module '.prisma/client'` or `@prisma/client did not initialize` | Run `pnpm db:generate`, then start again                                                                                                                                                                                                                                 |
| API exits with `Invalid environment configuration`                           | The message lists each missing or invalid variable. Fix them in `.env`                                                                                                                                                                                                   |
| `docker compose up` says `Set POSTGRES_PASSWORD in .env`                     | `.env` is missing or still has no password. Copy `.env.example` and fill it in                                                                                                                                                                                           |
| Readiness returns 503 with `database: down`                                  | Postgres isn't running or `DATABASE_URL` credentials don't match `POSTGRES_PASSWORD`. Check `docker compose ps` and `docker compose logs postgres`                                                                                                                       |
| Readiness returns 503 with `redis: down`                                     | Check `docker compose logs redis` and that the password in `REDIS_URL` matches `REDIS_PASSWORD`                                                                                                                                                                          |
| Port 5432 or 6379 already in use                                             | Stop the other service, or change `POSTGRES_PORT`/`REDIS_PORT` and the matching URLs in `.env`                                                                                                                                                                           |
| Integration tests refuse to run                                              | `TEST_DATABASE_URL` must point to a database whose name contains `test`. The `luminai_test` database is created the first time the Postgres container starts; if you created the volume before this, run `docker compose exec postgres createdb -U luminai luminai_test` |
| No email arrives                                                             | Check Mailpit at http://localhost:8025 and that the worker is running (`pnpm dev` starts it). `SMTP_URL` must be `smtp://localhost:1025`                                                                                                                                 |
| The course catalogue is empty                                                | No course has been published yet. Run `pnpm seed:demo` to load the six sample courses, then reload `/courses`                                                                                                                                                            |
| The mentor says "The mentor couldn't answer just now"                        | The message ends with a "Local setup" note saying what to fix: start Ollama, `ollama pull` the model in `AI_MODEL`, or raise `MENTOR_TIMEOUT_MS`. Restart `pnpm dev` after editing `.env`                                                                                |
| Changed the Postgres password after first start                              | The volume keeps the old one. Reset local data with `docker compose down -v` (this deletes local databases)                                                                                                                                                              |

## Contributing

- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:` …).
- Never commit `.env` or real credentials. `.env.example` holds placeholders only.
- Each change ships with tests, and authorisation changes ship with negative tests.
- Record architecture decisions as ADRs in `docs/adr` and reversible defaults in `docs/assumptions.md`.
