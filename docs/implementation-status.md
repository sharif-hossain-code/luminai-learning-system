# Implementation status

Last updated: 2026-11-29

## Current phase

**Phase 7: course retrieval (RAG). Complete and merged.** Bug fixes from local testing are in review (see "Bug fixes after local testing").

Phases 1 to 7 are complete and merged (Phase 6 in PR #6, Phase 7 in PR #7). AI provider (A6): free open-source models through Ollama, chosen by the product owner; see README "AI provider" for the Windows setup.

## Phase 0: inspection (done)

- The repository was empty apart from an initial commit.
- Tools used to build and verify: Node 22.23, pnpm 10.28, Git 2.43.
- The build environment had no working Docker daemon, so Postgres 16 and Redis 7 installed on the machine were used to verify migrations, seed and health checks. `docker-compose.yml` (Postgres 17 with pgvector, Redis 8.2) was written but **not run**; please run `docker compose up -d` once on a developer machine to confirm it.
- ADR-001 (modular monolith) and ADR-002 (workspace and stack) written. Assumptions are in `docs/assumptions.md`.

## Phase 1: what exists

| Task                                                | Status                | Evidence                                                                                                                                                      |
| --------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Workspace (pnpm, Turborepo, web + API scaffolds) | Done                  | `pnpm install --frozen-lockfile` from clean state                                                                                                             |
| 2. Docker Compose (Postgres + Redis)                | Written, not run here | See note above                                                                                                                                                |
| 3. API foundation                                   | Done                  | `/api/v1` prefix, Zod-validated config that fails fast, exact-origin CORS, request IDs, error envelope, Helmet headers, liveness/readiness, graceful shutdown |
| 4. Prisma baseline                                  | Done                  | `roles`, `users`, `user_profiles`, `sessions`; first migration; idempotent role seed                                                                          |
| 5. Redis connection                                 | Done                  | Readiness reports Redis; tested with Redis unavailable                                                                                                        |
| 6. Web foundation                                   | Done                  | Layout, Geist font, light/dark tokens, responsive shell, loading/error/not-found, reduced motion, `/status` page calling the API                              |
| 7. Shared contracts                                 | Done                  | `@luminai/contracts`: error envelope and health schemas                                                                                                       |
| 8. Test baseline                                    | Done                  | See below                                                                                                                                                     |
| 9. CI                                               | Done                  | `.github/workflows/ci.yml` is green on PR #1: lint, typecheck, unit, integration, build, Playwright and audit                                                 |
| 10. Docs                                            | Done                  | README, `.env.example`, ADRs, this file                                                                                                                       |

### Test results (local run, 2026-11-27)

| Suite                                          | Result                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `pnpm lint`                                    | 6/6 tasks pass                                                     |
| `pnpm typecheck`                               | 6/6 tasks pass                                                     |
| `pnpm test` (unit)                             | 23 tests pass (API 20, contracts 3)                                |
| `pnpm test:integration`                        | 15 tests pass (database 6, API 9)                                  |
| `pnpm build`                                   | Web, API, contracts, database build                                |
| `pnpm test:e2e` (Playwright, desktop + mobile) | 12 pass, 2 skipped by design (desktop-only and mobile-only checks) |
| `pnpm audit --prod --audit-level high`         | No known vulnerabilities (after the `effect` override)             |
| Deliberately failing unit test                 | `pnpm test` exits 1                                                |

## Phase 2: identity and profile

Designs: Figma file `IM8Asf7gw3rlQFwBxVqJRp` (sign up/in, check email, verify, forgot/reset password, onboarding steps 1–3, settings profile and security). Exports are in the project files under `design/figma-export/`.

| Gate item (requirements §14)        | Status              | Where                                                                                                                                  |
| ----------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Registration and email verification | Done                | `POST /auth/register`, `/auth/verify-email`, `/auth/resend-verification`; `/sign-up`, `/check-email`, `/verify-email`                  |
| Login, logout, session revocation   | Done                | `/auth/login`, `/auth/logout`, `/auth/logout-all`, `/auth/sessions`, `/auth/sessions/revoke-others`; Settings → Security               |
| Password reset                      | Done                | `/auth/forgot-password`, `/auth/reset-password`, `/auth/change-password`; `/forgot-password`, `/reset-password`                        |
| Profile and learning preferences    | Done                | `/users/me`, `/users/me/profile`, `/users/me/preferences`; onboarding and Settings → Profile                                           |
| RBAC guards and ownership checks    | Done                | Global `AuthGuard` with `@Roles`; `/admin/users` (list, search, role, status); every `/users/me` query is scoped to the session's user |
| Admin MFA                           | Pre-production task | Assumption A18                                                                                                                         |
| Authentication UI and validation    | Done                | Shared Zod schemas and password rules in `@luminai/contracts`                                                                          |
| Email delivery                      | Done                | BullMQ worker (`apps/api/src/worker.ts`), Mailpit for local mail                                                                       |
| OpenAPI                             | Done                | Generated from contracts at `/api/v1/openapi.json` (non-production); a test keeps it in sync with the routes                           |

Security controls are described in `docs/security/web-security.md`; decisions in ADR-003.

### Gate tests

| Required test                         | Covered by                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Correct/incorrect login               | `identity.integration.spec.ts` ("same error for a wrong password and an unknown email"), e2e "sign-in errors"                        |
| Expired/used verification token       | "rejects an expired verification link", "registers, blocks sign-in until verified, then verifies once", "invalidates the old link"   |
| Password reset single use             | "resets the password with a single-use link and signs out every session", "rejects an expired reset link"                            |
| Session revoked after logout          | "logout revokes the session", "logout-all", "revoke-others", e2e settings test                                                       |
| User A cannot access User B's profile | "only ever returns the caller's own account", "lets me revoke one, but not someone else's", "keeps each user's preferences separate" |
| Learner cannot call admin route       | "stops learners and anonymous callers", "stops content editors"                                                                      |
| Rate limiting works                   | `rate-limit.integration.spec.ts` (4 tests)                                                                                           |

### Test results (local run, 2026-11-27)

| Suite                                              | Result                                                                                                                                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | Pass (6/6 tasks)                                                                                                                                                                                |
| `pnpm test` (unit)                                 | 30 pass (API 23, contracts 7)                                                                                                                                                                   |
| `pnpm test:integration`                            | 60 pass (database 6, API 54)                                                                                                                                                                    |
| `pnpm build`                                       | Web, API, contracts, database build                                                                                                                                                             |
| `pnpm test:e2e` (desktop + mobile)                 | 28 pass, 2 skipped by design. Covers sign-up → verify → onboarding → dashboard, sign-in errors, protected-page redirect, password reset, invalid links, profile and sessions settings, sign-out |
| `pnpm audit --prod --audit-level high`             | No known vulnerabilities                                                                                                                                                                        |

Verified against local Postgres 16 and Redis 7 (no Docker in the build environment), using installed Chrome for Playwright.

### Differences from the design

- No "Continue with Google" (A13), no session location (A16), no avatar upload or delete-account section yet (A17).
- Reset password always signs out other devices, so the design's "Sign me out on other devices" checkbox is not shown.
- Two colour tokens adjusted for contrast (A11). Input borders now use the `border-input` token from design (A15, applied in Phase 4).
- The sidebar shows only Dashboard and Profile & settings; the other items arrive with their phases.

## Phase 3: course catalogue and content

Designs: the catalogue follows `designs/luminai-canvas/project/Catalog.dc.html`. Course detail and the course studio had no design, so they use the existing visual language (assumption A29). Decisions are in ADR-004; the model and workflow are described in `docs/architecture/course-content.md`.

| Gate item (requirements §14)                | Status | Where                                                                                                                     |
| ------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| Categories and course catalogue             | Done   | `GET /catalog/categories`, `GET /catalog/courses` (search, category, level, length, sort, pagination); `/courses`         |
| Course detail                               | Done   | `GET /catalog/courses/{idOrSlug}` (outline only, never lesson content); `/courses/[slug]`                                 |
| Admin course draft creation and editing     | Done   | `/admin/courses` CRUD; Course studio `/studio`, `/studio/courses/[id]`                                                    |
| Module, lesson and resource authoring       | Done   | `/admin/modules`, `/admin/lessons`, `/admin/resources`, reorder endpoints; lesson editor with blocks, live preview, links |
| Content validation and publication workflow | Done   | Draft → review → published → archived; `findPublishIssues` shown live in the editor; 422 `PUBLISH_VALIDATION_FAILED`      |
| Course version tracking                     | Done   | Immutable `course_versions` snapshots, `/admin/courses/{id}/versions`, version history in the studio                      |
| Categories management                       | Done   | `/admin/categories` (admins); `/studio/categories`                                                                        |
| Sample catalogue                            | Done   | `pnpm --filter @luminai/api seed:demo` publishes six courses through the authoring service                                |

### Gate tests

| Required test                                 | Covered by (`apps/api/test/courses.integration.spec.ts` unless noted)                                                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Draft courses hidden from learners            | "hides drafts and courses in review from learners and anonymous visitors", "shows a published course, and keeps later edits hidden until the next publish", "hides archived courses and lists every published version"   |
| Unauthorized editor/admin operations rejected | "rejects learners and anonymous callers on every authoring route", "stops an editor from touching another editor's course", "lets editors submit for review but not publish, archive, feature or reassign"               |
| Module and lesson order is deterministic      | "keeps module and lesson order deterministic and reorders exactly", "publishes modules and lessons in the authored order"                                                                                                |
| Publish validation blocks incomplete content  | "blocks publishing an empty course and lists what is missing", "blocks modules without lessons and lessons without content", "requires the media plus captions or a transcript for video lessons", `course-tree.spec.ts` |
| Rich text safely sanitized and rendered       | "stores typed HTML as literal text and never as markup"; `packages/contracts/src/content.spec.ts` (control characters, bidi overrides, unsafe URLs); the renderer builds React elements only                             |
| End to end                                    | `apps/web/e2e/catalog.spec.ts`, `apps/web/e2e/studio.spec.ts` (create → fix issues → publish → find in the catalogue)                                                                                                    |

### Test results (local run, 2026-11-28)

| Suite                                              | Result                                                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | Pass                                                                                                |
| `pnpm test` (unit)                                 | 60 pass (API 27, contracts 33)                                                                      |
| `pnpm test:integration`                            | 95 pass (database 10, API 85)                                                                       |
| `pnpm build`                                       | Web, API, contracts, database build                                                                 |
| `pnpm test:e2e` (desktop + mobile)                 | 36 pass, 2 skipped by design. The mobile password-reset test failed once and passed on the next run |

Verified against local Postgres 16 and Redis 7, using the preinstalled Chromium (`PLAYWRIGHT_EXECUTABLE_PATH`).

### Differences from the design

- Enrolment arrived in Phase 4: signed-in learners now see the enrol card instead of "Enrolment opens soon".
- Resources are https links only until object storage exists (A25). Cover images use the domain illustration.

## Phase 4: enrolment and learning journey

Designs: the lesson player follows `designs/luminai-canvas/project/Lesson.dc.html` and the dashboard follows `Dashboard.dc.html`. Screens with no design (enrol card states, My learning, locked and finished lesson states, mobile outline) were drawn in HTML in `designs/luminai-canvas/project/Learning.dc.html` first, because the Figma Starter plan hit its MCP call limit (assumption A33: recreate in Figma). Decisions are in ADR-005; rules and routes in `docs/architecture/learning-journey.md`.

| Gate item (requirements §14)         | Status | Where                                                                                                                             |
| ------------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Enrolment                            | Done   | `POST /courses/{id}/enrollments` (idempotent, unique per learner and course); enrol card on `/courses/[slug]`                     |
| Protected course and lesson access   | Done   | `GET /courses/{idOrSlug}/learning`, `GET /lessons/{id}`: enrolment and module locks checked on every read and write               |
| Lesson player for text, video, audio | Done   | `/learn/[slug]/[lessonId]`: outline with states and locks, HTML5 video/audio with captions and transcript, links for hosted media |
| Progress saves and resume            | Done   | `PUT /lessons/{id}/progress` (atomic upsert, never goes backwards); media position resumes on any device                          |
| Dashboard continue-learning card     | Done   | `GET /users/me/continue-learning`; dashboard continue card and My courses; My learning page `/learning`                           |
| Course and module progress           | Done   | `buildJourney` (required lessons in required modules, module states, locks, next lesson); course completion recorded once         |

### Gate tests

| Required test                                    | Covered by (`apps/api/test/learning.integration.spec.ts` unless noted)                                                                                                                                                                                                                              |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duplicate enrolment policy enforced              | "enrols once", "enforces one enrolment per learner and course under concurrent requests" (6 parallel requests, one row), "reactivates a withdrawn enrolment"                                                                                                                                        |
| Unenrolled learner denied protected content      | "denies lessons, the course view and progress writes to learners who are not enrolled", "returns 404 for lessons that are not in any live version", "opens modules in order and refuses locked lessons", "keeps an archived course open to enrolled learners only"; `apps/web/e2e/learning.spec.ts` |
| Progress write is idempotent or safe under retry | "is idempotent: retries keep one row, the first completion time and the highest percentage" (parallel and out-of-order writes)                                                                                                                                                                      |
| Course completion follows required lesson rules  | "completes lessons by their completion rule", "completes the course when every required lesson is complete"; `apps/api/src/learning/journey.spec.ts` (9 tests)                                                                                                                                      |
| Resume position persists across sessions         | "keeps the resume position across sessions and devices"; e2e resumes on a second browser context                                                                                                                                                                                                    |
| End to end                                       | `apps/web/e2e/learning.spec.ts`: enrol → locked module → complete → resume on another device → finish → completed everywhere; outsiders redirected; My learning empty state                                                                                                                         |

### Test results (local run, 2026-11-28)

| Suite                                              | Result                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | Pass                                                                                                                                 |
| `pnpm test` (unit)                                 | 69 pass (API 36, contracts 33)                                                                                                       |
| `pnpm test:integration`                            | 110 pass (database 10, API 100)                                                                                                      |
| `pnpm build`                                       | Web, API, contracts, database build                                                                                                  |
| `pnpm test:e2e` (desktop + mobile)                 | 42 pass, 2 skipped by design. The desktop password-reset test (Phase 2) timed out in one of three full runs and passed on the others |
| `pnpm audit --prod --audit-level high`             | No known vulnerabilities                                                                                                             |

Verified against local Postgres 16 and Redis 7, using the preinstalled Chromium (`PLAYWRIGHT_EXECUTABLE_PATH`). Screenshots (desktop and mobile, light and dark) are in the project files under `screenshots/phase-4/`.

### Differences from the design

- The AI mentor panel beside the lesson arrives with Phase 6, so the lesson column is wider.
- The dashboard's Up next, Weekly goal, Mentor suggestion and Recent achievement cards need data from later phases (assessments, practice, mentor), so they are not shown rather than invented.
- The design's module quiz in the outline arrived with assessments (Phase 5).

## Phase 5: assessments

Designs: no quiz screens existed beyond the outline's "Module 2 quiz" item and the dashboard's "Up next" card, so every screen was drawn first in HTML in `designs/luminai-canvas/project/Assessment.dc.html` (outline, start page and its states, taking the quiz, results with AI feedback, dashboard Up next, studio curriculum and quiz editor), because of the Figma Starter limit (A33, A42: recreate in Figma). Decisions are in ADR-006; model, routes and rules in `docs/architecture/assessments.md`.

| Gate item (requirements §14)                | Status | Where                                                                                                                          |
| ------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Assessment and question editor              | Done   | Studio: quiz rows and "Add quiz" per module, final assessment, `/studio/courses/[id]/assessments/[id]`; `/admin/assessments/*` |
| Learner assessment screen                   | Done   | `/learn/[slug]/quiz/[id]` start page; attempt page with autosave; outline items; dashboard Up next                             |
| Attempt lifecycle                           | Done   | Start (one open attempt, attempt limit), autosave, submit (locked row, one transaction), pinned to the course version          |
| Scoring and results                         | Done   | `grading.ts`; results page with score, pass mark, per-question review, answers revealed by feedback mode                       |
| Rubric-based feedback for supported tasks   | Done   | Writing questions: per-criterion AI feedback bounded by the rubric, marked AI and not scored (mock provider until A6)          |
| Course completion includes required quizzes | Done   | `buildJourney`; completion recomputed on submit                                                                                |

### Gate tests

| Required test                                    | Covered by (`apps/api/test/assessments.integration.spec.ts` unless noted)                                                                                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Answer keys never in learner response            | "answer keys never appear in learner responses before the review allows them" (catalogue, learning, start page, attempt, save, submit, up next scanned); "reveals answers and explanations once the learner passes"; "shows only the score in SCORE_ONLY mode"; e2e |
| Attempt ownership enforced                       | "returns 404 for someone else's attempt on every attempt route"; "refuses learners who are not enrolled, and locked quizzes"; "rejects learners and other editors on every quiz authoring route"                                                                    |
| Submitted attempt can't be changed improperly    | "autosaves answers, then refuses any change once submitted"; "lets exactly one of two concurrent submits through"; "opens one attempt at a time, even under concurrent starts"; "keeps an open attempt on the version it started with after a republish"            |
| Score correct across question types              | "scores every question type and marks writing feedback as AI-generated"; "stops new attempts once the limit is used"; `apps/api/src/assessments/grading.spec.ts`                                                                                                    |
| AI feedback clearly marked and bounded by rubric | "scores every question type and marks writing feedback as AI-generated"; `apps/api/src/assessments/writing-feedback.spec.ts` (unknown criteria dropped, rubric order kept, text clipped, notice and `generatedBy: 'AI'`)                                            |
| End to end                                       | `apps/web/e2e/assessments.spec.ts`: editor adds a quiz with three question types in the studio and publishes; learner finishes the lesson, takes the quiz, passes, gets AI feedback, finishes the course                                                            |

### Test results (local run, 2026-11-28)

| Suite                                              | Result                                                                                                                     |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | Pass                                                                                                                       |
| `pnpm test` (unit)                                 | 96 pass (API 63, contracts 33)                                                                                             |
| `pnpm test:integration`                            | 125 pass (database 10, API 115)                                                                                            |
| `pnpm build`                                       | Web, API, contracts, database build                                                                                        |
| `pnpm test:e2e` (desktop + mobile)                 | 44 pass, 2 skipped by design. The known flaky password-reset test (Phase 2) timed out in one full run and passed on re-run |

Verified against local Postgres 16 and Redis 7, using the preinstalled Chromium (`PLAYWRIGHT_EXECUTABLE_PATH`). Screenshots (desktop and mobile, light and dark) are in the project files under `screenshots/phase-5/`.

### Differences from the design

- The dashboard design's "Due Sunday" chip is left out: courses have no due dates (A40).
- Speaking practice in "Up next" arrives with the practice phase.
- Writing feedback comes from the built-in practice checker until an AI provider is chosen (A6); the page says so.

## Phase 6: text AI mentor

Designs: `Mentor.dc.html` (chat) and `Lesson.dc.html` (lesson panel) existed. Every other state was drawn first in HTML in `designs/luminai-canvas/project/MentorStates.dc.html` (new conversation, failed and stopped replies, daily limit, rename and delete, mobile, lesson panel before the first question, Settings → Mentor, dark), because of the Figma Starter limit (A46). Decisions are in ADR-007; model, routes and screens in `docs/architecture/ai-mentor.md`.

| Gate item (requirements §14)                    | Status | Where                                                                                                                    |
| ----------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| Per-user mentor profile                         | Done   | `ai_mentors`; `GET/PATCH /mentor/profile`; Settings → Mentor (name, teaching style, delete all)                          |
| Conversation create, list, rename, delete       | Done   | `/mentor/conversations*`; list grouped Today / This week / Earlier with rename in place and a delete dialog              |
| Message persistence                             | Done   | `ai_messages` with status, request id, tokens, latency; cursor pagination                                                |
| Provider abstraction and mock provider          | Done   | `apps/api/src/ai`: `AiProvider`, `MockAiProvider` (default outside production)                                           |
| One production provider adapter                 | Done   | `AnthropicProvider` (Claude), `AI_PROVIDER=anthropic`; also used for Phase 5 writing feedback                            |
| SSE streaming UI                                | Done   | `POST …/messages` event stream; web proxy passes streams through; `/mentor`, `/mentor/[id]`, lesson panel                |
| Quotas, timeout, cancellation and usage logging | Done   | Rolling 24 h allowance with an advisory lock; `MENTOR_TIMEOUT_MS`; Stop aborts and stores `CANCELLED`; `ai_usage_events` |
| AI disclosure and error states                  | Done   | "AI-generated" on every reply; failed, stopped and limit states; `/ai-disclosure` rewritten                              |

### Gate tests

| Required test                            | Covered by (`apps/api/test/mentor.integration.spec.ts` unless noted)                                                                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conversation ownership enforced          | "creates, lists, renames and deletes only the learner’s own conversations" (404 on every route for others); "needs a signed-in learner, and course or lesson context they can open"             |
| Provider failure handled without leaking | "reports provider failures without details, keeps partial text as failed, and charges nothing"; `apps/api/src/ai/providers.spec.ts` (error mapping)                                             |
| Streaming completion and failure events  | "streams started, deltas, completed and usage, and stores both messages"; "stops a reply that runs past the time limit" (`AI_TIMEOUT`)                                                          |
| Client disconnect and cancellation       | "cancels generation when the client goes away and records the reply as cancelled" (real HTTP connection aborted mid-stream)                                                                     |
| Duplicate request doesn't duplicate      | "does not duplicate a message when the same request is sent again"; "lets exactly one of two concurrent identical requests through"; "retries a failed reply in place with the same request id" |
| Usage limit enforced                     | "enforces the daily limit before streaming, with Retry-After" (includes parallel sends)                                                                                                         |
| End to end                               | `apps/web/e2e/mentor.spec.ts`: settings, new chat, failure and retry, reload, rename, delete; lesson panel, resume and Expand                                                                   |

### Test results (local run, 2026-11-28)

| Suite                                              | Result                                                                                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | Pass                                                                                                                                                                     |
| `pnpm test` (unit)                                 | 116 pass (API 83, contracts 33)                                                                                                                                          |
| `pnpm test:integration`                            | 137 pass (database 10, API 127)                                                                                                                                          |
| `pnpm build`                                       | Web, API, contracts, database build                                                                                                                                      |
| `pnpm test:e2e` (desktop + mobile)                 | 48 pass, 2 skipped by design. Across runs, the known password-reset test (Phase 2) and one catalogue test each timed out once under full-suite load and passed on re-run |

Verified against local Postgres 16 and Redis 7 with the mock provider. The Ollama adapter has unit tests and was run over real HTTP against a stand-in server; a real Ollama download was blocked in the build environment, so the first run with a real model happens on your PC. The Claude adapter is covered by unit tests only. Screenshots (desktop and mobile, light and dark) are in the project files under `screenshots/phase-6/`.

### Differences from the design

- The "Practise saying it out loud" voice action is left out until the speech phase.
- Settings tabs keep the app's existing underline style rather than the segmented control drawn in board 7.

## Phase 7: course retrieval (RAG)

Designs: the mentor chat, lesson panel and studio layouts existed; cited answers, "general guidance", source chips on mobile and the Course studio "Mentor search" panel (all states, light and dark) were drawn first in `designs/luminai-canvas/project/Retrieval.dc.html` (A48). Decisions and the benchmark are in ADR-008; pipeline, tables and routes in `docs/architecture/course-retrieval.md`.

| Gate item (requirements Phase 7)         | Status | Where                                                                                                                                                  |
| ---------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ingestion pipeline                       | Done   | Publish queues an index job (`content-index` queue, worker; inline in tests); `ContentIndexer` in `apps/api/src/rag`                                   |
| Chunking and embeddings                  | Done   | `chunker.ts` (course overview + lesson sections at headings, 250–1,600 characters); `OllamaEmbeddings` (`nomic-embed-text`), mock hashing embeddings   |
| pgvector schema and index for the corpus | Done   | `content_indexes`, `content_chunks` (`vector` + trigger-filled `tsvector`, GIN). Exact search scoped per index; HNSW measured and not needed yet (A52) |
| Versioned indexing and re-indexing       | Done   | One index per version, embedding model and chunker version; republish replaces, unreachable versions pruned; `rag:index [--force]`; studio Re-index    |
| Permission-aware retrieval               | Done   | `LearningService.retrievalScope`: enrolled, not withdrawn, effective version, unlocked lessons only; checked on every message                          |
| Source citations in answers              | Done   | Numbered `<source>` passages in prompt `mentor-v2`; only offered numbers are kept; `sources` and `grounded` stored on each reply; badges and chips     |
| Retrieval evaluation dataset             | Done   | `apps/api/src/rag/eval` (28 questions, 3 off-topic); `rag:eval` with your embeddings; integration test with mock embeddings                            |

### Gate tests

| Required test                              | Covered by (`apps/api/test/rag.integration.spec.ts` unless noted)                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Draft content can't be retrieved           | "never indexes drafts or quiz answer keys"; a never-published course can't be re-indexed (409)                                                   |
| No access outside the learner's permission | "returns nothing from courses the learner isn't enrolled in"; locked lessons; withdrawn learners                                                 |
| Deleted or unpublished content filtered    | "republishing replaces the old version's chunks"; archived courses stay only for learners enrolled in them; pruning                              |
| Retrieval returns correct metadata         | "returns passages with course, module, lesson and section metadata"; mentor replies store matching sources                                       |
| Prompt injection can't override rules      | Injected lesson text stays escaped data and invented citations ([7], [0]) are dropped; `apps/api/src/mentor/prompt.spec.ts` "retrieved passages" |
| End to end                                 | `apps/web/e2e/mentor.spec.ts` (sources, general guidance, source link, lesson panel "From:"); `studio.spec.ts` (Mentor search Ready)             |

Evaluation with mock embeddings (integration run): hybrid search found the right lesson in the top 4 for 100% of questions (MRR 0.87) and rejected 100% of off-topic questions; keyword-only search found 84% (MRR 0.69). Real embeddings are evaluated with `rag:eval` on your PC.

### Test results (local run, 2026-11-29)

| Suite                                              | Result                                                                                                        |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | Pass                                                                                                          |
| `pnpm test` (unit)                                 | 143 pass (API 106, contracts 37)                                                                              |
| `pnpm test:integration`                            | 153 pass (database 10, API 143)                                                                               |
| `pnpm test:e2e` (desktop + mobile)                 | 49 pass, 2 skipped by design, 1 failed: the known flaky password-reset test (Phase 2), which passes on re-run |

Verified against local Postgres 16 with pgvector and Redis 7, using the mock AI provider and mock embeddings. A real Ollama download was blocked in the build environment, so the first run with `nomic-embed-text` happens on your PC. Screenshots (desktop and mobile, light and dark) are in the project files under `screenshots/phase-7/`.

### Differences from the design

- The lesson panel shows one "From:" link for the lesson; the full page shows all cited sources plus up to two related lessons.
- Source badges link to the lesson only after the reply finishes, so a link never moves while text streams in.

## Bug fixes after local testing (2026-11-29)

Reported by the product owner while running `pnpm dev` on Windows.

| Report                                                                                                   | Cause                                                                                                                                                                                                                        | Fix                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-up (and other buttons) stay on the spinner when used again                                          | `cacheComponents` keeps a page's React state when you leave it, and the browser's back/forward cache does the same. A busy flag set before navigating came back still on, so the button stayed disabled                      | `usePending` (`apps/web/src/lib/use-pending.ts`) clears itself when the page is hidden or restored. Used by sign-up, sign-in, sign-out, reset and request-link forms, enrol, lesson complete, start quiz, submit quiz and new course. e2e test added |
| The AI mentor doesn't answer                                                                             | Any Ollama problem (not running, model not pulled, slow first load) showed the same "couldn't answer" message; the reason was only in the API log                                                                            | Outside production, the failure message ends with a "Local setup" note that says what to do (`apps/api/src/ai/setup-hint.ts`, unit tested). Never includes provider output                                                                           |
| No courses in the catalogue                                                                              | `pnpm db:seed` only adds roles and categories. The sample-course command in the README failed on a fresh copy because it built the API without the shared packages, and the sample courses were never indexed for the mentor | Root `pnpm seed:demo` builds what it needs, loads the six courses and indexes them; root `pnpm rag:index`. The empty catalogue now says "No courses yet" and, locally, how to load the samples                                                       |
| (found in the sweep) Mentor pages logged a Next.js "uncached data outside Suspense" error in development | The mentor and mentor-settings pages loaded data without a Suspense boundary                                                                                                                                                 | Wrapped in Suspense with a skeleton, like the other pages                                                                                                                                                                                            |

Results (local run): `pnpm lint`, `pnpm typecheck` pass; `pnpm test` 146 pass (API 109, contracts 37); `pnpm test:integration` 153 pass (one email-queue test failed while a `pnpm dev` worker shared the same Redis and passed when re-run alone); `pnpm test:e2e` 51 pass, 2 skipped by design, 1 failed once (the quiz "You finished the course" check on desktop, which then passed 2 of 2 runs). The mentor was checked in the browser against a stand-in Ollama server (running, stopped, and missing model), since real Ollama can't be downloaded in the build environment.

## Known issues and debt

- Docker Compose not yet run (see above).
- No Content Security Policy on the web app yet (see assumption A10).
- Docker Compose now includes Mailpit; like Postgres and Redis it was written but not run here.
- Media hosted on other sites can't report progress; such lessons should use "Mark complete" (A32).
- Progress numbers are computed per request from the snapshot (ADR-005); a stored projection may be needed at scale.
- A course page for an unknown slug shows the not-found page with status 200 (the page streams); it is marked `noindex`.
- The password-reset e2e test occasionally times out under full-suite load (desktop and mobile seen) and passes on re-run; CI retries once. Worth a closer look.
- Breached-password check and admin MFA are pre-production tasks (A18, A19).
- No Dockerfiles yet: they depend on the hosting choice (assumption A5).
- Writing feedback runs inside the submit request (now 20 s timeout). With a real provider it may need to move to the worker (ADR-006, ADR-007).
- The mentor sends recent history only (20 turns); there are no conversation summaries yet.
- Usage events record tokens and latency, but there's no cost report yet.
- The catalogue e2e test timed out once under full-suite load (Phase 6 run) and passed on re-run.
- Retrieval has no approximate vector index; add HNSW when one learner's scope passes about 100,000 chunks (A52, ADR-008).
- Embedding a large course runs in one worker job (5-minute limit, then the index falls back to keywords only).
- The quiz e2e test's "You finished the course" check failed once on desktop (the page refresh after submitting arrived late) and passed on re-run.
- For a learner, `/studio` logs a Next.js development notice that it "could not validate instant navigation" (the gate hides the studio). Harmless; production is unaffected.

## Next task

**Try the mentor with Ollama locally** (`ollama pull llama3.2` and `ollama pull nomic-embed-text`, then `pnpm seed:demo`), then **Phase 8, task 1:** voice practice: microphone permission flow and bounded audio capture, with speech-to-text and text-to-speech adapters (free open-source options first).
