# Tasks: Admin Pipeline Console

**Input**: Design documents in `specs/003-admin-pipeline-console/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Note**: migrations shipped as 1000000000010/011 (not 05/06).

**Tests**: Included. Constitution VII and VIII require validation, error-path, and authorization
tests for every new endpoint, and worker tests for stage data the console displays.

**Organization**: Tasks are grouped by user story so each story can be built and tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1–US5 from spec.md

## Path Conventions

- API: `apps/api/src/`, tests `apps/api/test/`, migrations `apps/api/migrations/`
- Console: `apps/admin/src/`
- Worker: `workers/methodology-extractor/src/`, tests `workers/methodology-extractor/tests/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: New console workspace and configuration

- [X] T001 Create the `apps/admin` workspace package `@travel-emissions/admin`: `apps/admin/package.json` (react, react-dom, react-router; dev: vite, @vitejs/plugin-react, vitest, @testing-library/react, jsdom, typescript; scripts `dev`, `build`, `typecheck`, `test`), `apps/admin/tsconfig.json` extending `tsconfig.base.json` with DOM libs and `jsx: react-jsx`, `apps/admin/vite.config.ts` (`base: '/admin/'`, dev proxy for `/internal` and `/admin/auth` to `http://localhost:3000`, vitest `environment: 'jsdom'`), `apps/admin/index.html`, `apps/admin/src/main.tsx`; run `pnpm install` to update `pnpm-lock.yaml`
- [X] T002 [P] Extend `eslint.config.js` to lint `apps/admin/**/*.{ts,tsx}` with browser globals and ignore `apps/admin/dist`
- [X] T003 [P] Add `ADMIN_CONSOLE`, `EXTRACTION_MODELS`, `EXTRACTION_PROMPT_VERSIONS` with comments to `.env.example` (research R11, contracts/admin-api.md "Console static hosting")

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Schema, admin identity, access guard, audit, storage read, redaction, console shell

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T004 Create migration `apps/api/migrations/1000000000005_admin-auth.sql` (Up and Down) with tables per data-model.md: `admin_users` (`admin_users.id`, `admin_users.email`, `admin_users.display_name`, `admin_users.password_hash`, `admin_users.disabled_at`, `admin_users.created_at`), `admin_sessions` (`admin_sessions.token_hash`, `admin_sessions.admin_id`, `admin_sessions.expires_at`, `admin_sessions.created_at`), `admin_audit_log` (`admin_audit_log.id`, `admin_audit_log.actor`, `admin_audit_log.action` with CHECK on the listed values, `admin_audit_log.object_type`, `admin_audit_log.object_id`, `admin_audit_log.details`, `admin_audit_log.at` and both indexes)
- [X] T005 Create migration `apps/api/migrations/1000000000006_pipeline-console.sql` (Up and Down) per data-model.md: `extraction_run_stages` (`extraction_run_stages.run_id`, `extraction_run_stages.stage`, `extraction_run_stages.status`, `extraction_run_stages.started_at`, `extraction_run_stages.ended_at` with CHECK ended_at ≥ started_at, `extraction_run_stages.details`), `extraction_run_logs` (`extraction_run_logs.seq`, `extraction_run_logs.run_id`, `extraction_run_logs.stage`, `extraction_run_logs.level`, `extraction_run_logs.message` with length CHECK, `extraction_run_logs.at`, index), `value_decisions` (`value_decisions.run_id`, `value_decisions.candidate_id`, `value_decisions.decision`, `value_decisions.approver`, `value_decisions.approver_type`, `value_decisions.checks` with CHECK non-empty when `ai`, `value_decisions.note`, `value_decisions.version`, `value_decisions.decided_at`), `pipeline_settings` (`pipeline_settings.key` with CHECK on the four keys, `pipeline_settings.value`, `pipeline_settings.updated_at`), `worker_heartbeats` (`worker_heartbeats.worker_id`, `worker_heartbeats.seen_at`); alter `extraction_runs` (status CHECK adds `cancelled`; add `extraction_runs.settings`, `extraction_runs.parent_run_id`, `extraction_runs.cancel_requested_at`, `extraction_runs.started_at`, `extraction_runs.created_by`); alter `review_decisions` (add `review_decisions.approver_type`, `review_decisions.checks`)
- [X] T006 [P] Implement `apps/api/src/admin/admin-session.ts`: `hashPassword`/`verifyPassword` with `crypto.scrypt` and `timingSafeEqual` in the `data-model.md` `admin_users.password_hash` format; `createSession(pool, adminId)` returning a random 32-byte base64url token and storing only its SHA-256 as `admin_sessions.token_hash` with `admin_sessions.expires_at` = now + 12 h; `findSession(pool, token)` returning `{ id, email, display_name }` or null when expired or `admin_users.disabled_at` is set; `deleteSession`
- [X] T007 [P] Implement `apps/api/src/admin/audit.ts`: `writeAudit(client, actor, action, objectType, objectId, details)` inserting into `admin_audit_log` (values per data-model.md `admin_audit_log.action`), taking a pg client so callers write it inside their own transaction
- [X] T008 Implement `apps/api/src/admin/admin-cli.ts` with `create --email --name` (password read from stdin without echo, min 12 chars, email lower-cased per data-model.md `admin_users.email`) and `disable --email` (sets `admin_users.disabled_at`, deletes that admin's sessions); add script `"admin": "tsx src/admin/admin-cli.ts"` to `apps/api/package.json`
- [X] T009 Implement `apps/api/src/admin/auth.controller.ts`: `POST /admin/auth/login` (zod body, same 401 message for unknown/wrong/disabled, `RateLimiter` from `apps/api/src/common/rate-limit.ts` keyed email+IP at 10 per 15 min → 429, sets `tcx_admin` cookie HttpOnly, SameSite=Strict, Path=/, Max-Age 43200, Secure when NODE_ENV=production, audit `admin.login`), `POST /admin/auth/logout` (204, delete session, clear cookie), `GET /admin/auth/me` (per contracts/admin-api.md "Auth")
- [X] T010 Implement `apps/api/src/review/internal-access.guard.ts` accepting a valid `x-internal-token` (same timing-safe check as today, actor `{ kind: 'service' }`) or a valid `tcx_admin` session (actor `{ kind: 'admin', id, name }`), setting `req.actor`, else `401 UNAUTHORIZED`; swap it in for `InternalAuthGuard` in `apps/api/src/review/sources.controller.ts`, `extractions.controller.ts`, `releases.controller.ts`, `metrics.controller.ts`, update references in `apps/api/src/common/auth/api-key.guard.ts` and `apps/api/src/providers/health.ts`, delete `apps/api/src/review/internal-auth.guard.ts`
- [X] T011 Create `apps/api/src/admin/admin.module.ts` (AuthController, PG_POOL provider reuse) and import it in `apps/api/src/app.module.ts`
- [X] T012 [P] Add `get(key): Promise<Buffer>` to the `ObjectStorage` interface and implementation in `apps/api/src/review/object-storage.ts` (404 from storage → `ApiError(404, 'NOT_FOUND')`), plus the in-memory fake in `apps/api/test/helpers.ts`
- [X] T013 [P] Implement `apps/api/src/review/redact.ts`: `redact(text)` and `redactJson(value)` masking `Authorization`/`x-api-key`/`x-internal-token` values, `Bearer <token>`, `sk-…`/`sk-ant-…` keys, and literal values of `INTERNAL_API_TOKEN`, `LLM_API_KEY`, `LLM_CROSSCHECK_API_KEY` env vars (research R7)
- [X] T014 [P] Implement `apps/admin/src/api.ts`: `api<T>(method, path, body?)` using `fetch` with `credentials: 'same-origin'` and JSON, throwing a typed error from the `{ error: { code, message, details } }` envelope, redirecting to `/admin/login` on 401
- [X] T015 Implement console shell: `apps/admin/src/App.tsx` (React Router routes for all pages in plan.md, auth guard calling `/admin/auth/me`, nav, logout) and `apps/admin/src/pages/Login.tsx` (email/password form, error display)
- [X] T016 Implement `apps/api/src/admin/static.ts` serving `apps/admin/dist` at `/admin/*` with SPA fallback to `index.html` and headers `Content-Security-Policy: default-src 'self'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, only when `ADMIN_CONSOLE=on`; call it from `configureApp` in `apps/api/src/app.ts`
- [X] T017 [P] Write `apps/api/test/admin-auth.spec.ts`: login success sets cookie attributes; wrong password, unknown email, disabled admin give identical 401; 11th attempt → 429; logout clears session; `me` 401 after expiry; guard accepts token, accepts cookie, rejects neither with 401 on `/internal/sources`
- [X] T018 [P] Write `apps/api/test/redact.spec.ts` covering every pattern in T013 and a secret env value embedded in JSON

**Checkpoint**: Admin can log in; existing scripts still work with the internal token; `pnpm check` green

---

## Phase 3: User Story 1 - Upload a source document and start extraction (Priority: P1) 🎯 MVP

**Goal**: Admin uploads a source with metadata, sees duplicates, and starts a queued run

**Independent Test**: Quickstart scenarios 1–5 (up to "run queued with settings snapshot")

### Tests for User Story 1

- [X] T019 [P] [US1] Write `apps/api/test/sources.spec.ts`: list pagination and fields per contracts/admin-api.md "Sources", detail with runs, 404 unknown id, 400 non-uuid, audit `source.upload` written only when `created: true`, duplicate upload returns `created: false`
- [X] T020 [P] [US1] Write `apps/api/test/runs.spec.ts` (US1 part): `POST /internal/extractions` stores `extraction_runs.settings` snapshot from defaults and from allowed overrides, 400 for a model not in `EXTRACTION_MODELS`, `created_by` = admin name for cookie actor and `service` for token; `GET /internal/runs` filters by status/source, 400 bad status, `worker.available` false with no heartbeat and true with one < 30 s old

### Implementation for User Story 1

- [X] T021 [US1] Implement `apps/api/src/review/settings.ts`: `allowedSettings()` from `EXTRACTION_MODELS`/`EXTRACTION_PROMPT_VERSIONS` env (comma lists, trimmed), `readSettings(pool)` merging `pipeline_settings` rows over defaults (first allowed model/prompt, `ocr_enabled` false, `max_parallel_runs` 1), `validateSettings(partial)` enforcing data-model.md `pipeline_settings.value` rules and throwing `ApiError(400)` with allowed values in details, `runSnapshot(pool, overrides)` producing the `extraction_runs.settings` shape
- [X] T022 [US1] Extend `apps/api/src/review/sources.controller.ts`: `GET /internal/sources` (cursor on `created_at,id`, `run_count`), `GET /internal/sources/:id` (source + runs); write audit `source.upload` in the register path when a new row is created
- [X] T023 [US1] Extend `apps/api/src/review/extractions.controller.ts` `POST`: optional `settings` in the zod body, snapshot via `runSnapshot` into `extraction_runs.settings`, `extraction_runs.created_by` from `req.actor`, audit `run.start`, all in one transaction
- [X] T024 [US1] Create `apps/api/src/review/runs.controller.ts` with `GET /internal/runs` (filters `status`, `source_id`, cursor pagination, `queued_for_s`, `worker: { available, last_seen_at }` from `worker_heartbeats.seen_at` < 30 s); register it in `apps/api/src/review/review.module.ts`
- [X] T025 [P] [US1] Implement `apps/admin/src/pages/Sources.tsx`: source list and upload form (file to base64, publisher, title, year, URL, licence fields, media type from extension, filename sanitized to the server's `[\w.-]{1,100}` rule), duplicate notice linking the existing source when `created: false`, field-level error messages
- [X] T026 [P] [US1] Implement `apps/admin/src/pages/SourceDetail.tsx`: metadata, licence status warning, runs list, "Start run" button posting to `/internal/extractions` then navigating to the run
- [X] T027 [US1] Implement `apps/admin/src/pages/Runs.tsx`: run list with status filter, queued wait time, worker-unavailable banner

**Checkpoint**: Upload → queued run works from the console alone (SC-001)

---

## Phase 4: User Story 2 - Watch a run as a pipeline with live logs (Priority: P1)

**Goal**: Worker records stages, logs and LLM calls; console shows them as a live 7-stage flow

**Independent Test**: Quickstart scenarios 5–7

### Tests for User Story 2

- [X] T028 [P] [US2] Write `workers/methodology-extractor/tests/test_stage_reporting.py` with a fake store: successful run writes upload/parse/extract/validate/draft rows in order with details per contracts/worker-stage-reporting.md; failure in extract marks extract `failed` with `{ error }` and validate/draft `skipped`; log lines recorded with stage; extract details list one call record per LLM call with request/response keys; request bodies contain no header or key values
- [X] T029 [P] [US2] Write `workers/methodology-extractor/tests/test_pg_store.py` (skipped without `DATABASE_URL`, like existing pg tests): `claim_next` respects `max_parallel_runs`, returns settings, sets `started_at`; heartbeat upsert; `finish` updates only `running` rows
- [X] T030 [P] [US2] Extend `apps/api/test/runs.spec.ts`: `GET /internal/runs/:id` stage list including derived review/publish stages and `skipped` after failure; `GET /logs?after=` returns only newer `seq` and respects `limit ≤ 500`; `GET /llm/:n/:part` pages large bodies; every log and body is redacted; 404 unknown run/call

### Implementation for User Story 2

- [X] T031 [US2] Extend `workers/methodology-extractor/src/ingestion/pg_store.py` per contracts/worker-stage-reporting.md: `claim_next` with `max_parallel_runs` limit, `started_at`, returning `settings` and writing the `upload` stage row; `heartbeat(worker_id)` on `worker_heartbeats.worker_id`/`worker_heartbeats.seen_at`; `stage_start`/`stage_end` writing `extraction_run_stages.status`/`extraction_run_stages.details`; `log` writing `extraction_run_logs.level`/`extraction_run_logs.message` (truncate to the data-model.md limit); `finish` restricted to `WHERE status = 'running'`
- [X] T032 [US2] Extend `workers/methodology-extractor/src/ingestion/runner.py`: add `settings` to `QueuedRun`, a `Reporter` protocol (`stage_start`, `stage_end`, `log`) passed into the pipeline, and on exception mark the failing stage `failed` and remaining stages `skipped` before `finish(..., 'failed')`
- [X] T033 [US2] Extend `workers/methodology-extractor/src/ingestion/pipeline.py`: wrap parse/extract/validate/draft in reporter calls with the stage details in data-model.md `extraction_run_stages.details`; apply `run.settings` (model and prompt version to the LLM client, `ocr_enabled` to parsing); log block counts, OCR pages, flag counts
- [X] T034 [US2] Extend `workers/methodology-extractor/src/extraction/llm_client.py`: a per-run trace wrapper that writes `extractions/<run>/llm/NNN-request.json` and `NNN-response.json` via the worker's object storage (same body format as the `LLM_TRACE_DIR` wrapper, never headers) and returns `{ n, request_key, response_key, ms }` records for the extract stage details
- [X] T035 [US2] Add a `loop` command to `workers/methodology-extractor/src/ingestion/cli.py`: generate `worker_id` as hostname:pid, heartbeat each poll, call `run_once`, sleep 2 s when the queue is empty, exit cleanly on Ctrl+C; document it in the module docstring
- [X] T036 [US2] Extend `apps/api/src/review/runs.controller.ts` with `GET /internal/runs/:id` (`RunDetail` per contracts/admin-api.md, deriving `review` from `value_decisions` and `publish` from linked releases), `GET /internal/runs/:id/logs` (`after`, `stage`, `limit`), `GET /internal/runs/:id/llm/:n/:part` (read via `storage.get`, `offset`/`limit` paging); pass every log message and body through `redact`/`redactJson`
- [X] T037 [P] [US2] Implement `apps/admin/src/components/StageStepper.tsx` (7 stages, status colors, duration, selected stage) with `apps/admin/src/test/StageStepper.test.tsx` covering status mapping and skipped-after-failure display
- [X] T038 [P] [US2] Implement `apps/admin/src/components/StagePanel.tsx`, `LogView.tsx` (append-only, level styling), `LlmBody.tsx` (paged JSON body), showing parse/extract/validate/draft details and, for validate flags, value, cited location, excerpt and reason
- [X] T039 [US2] Implement `apps/admin/src/pages/RunPipeline.tsx`: load `RunDetail`, poll detail and `logs?after=last_seq` every 2 s while status is `queued` or `running`, stop when terminal, highlight failed stage and error summary

**Checkpoint**: US1 + US2 = MVP console view; stage changes visible within 5 s (SC-002, SC-003)

---

## Phase 5: User Story 3 - Review and approve draft values (Priority: P1)

**Goal**: Per-value decisions with approver recorded; release publish through the existing gate

**Independent Test**: Quickstart scenarios 10–13

### Tests for User Story 3

- [X] T040 [P] [US3] Write `apps/api/test/values.spec.ts`: list merges draft candidates, flags and decisions; admin decision records session name and `human`; body cannot carry a replacement value (strict schema 400); `expected_version` mismatch → 409 with `details.current`; run not in `review` → 409; unknown candidate → 404; last decision moves run to `approved` (≥1 accept) or `rejected`; service actor with `approver_type: ai` and empty `checks` → 400
- [X] T041 [P] [US3] Extend `apps/api/test/review.spec.ts`: release `approve` decision refused 409 while the referenced run has undecided candidates; admin actor's body `reviewer` ignored in favour of session name; `approver_type`/`checks` stored; `GET /internal/releases` lists releases; audit rows for submit/decide/publish

### Implementation for User Story 3

- [X] T042 [US3] Create `apps/api/src/review/values.controller.ts`: `GET /internal/runs/:id/values` (read `output_object_key` draft via `storage.get`, merge `validation_flags` and `value_decisions`), `PUT /internal/runs/:id/values/:candidateId/decision` with strict zod body, writing `value_decisions.decision`, `value_decisions.approver`, `value_decisions.approver_type`, `value_decisions.checks`, `value_decisions.note`, `value_decisions.version`, `value_decisions.decided_at` under optimistic concurrency, transitioning the run when none are undecided, audit `value.decide`, one transaction; register in `review.module.ts`
- [X] T043 [US3] Extend `apps/api/src/review/approval.service.ts` and `releases.controller.ts`: accept and store `review_decisions.approver_type` and `review_decisions.checks`; reviewer from `req.actor` when admin; refuse `approve` when `extraction_run_id` has undecided candidates; add `GET /internal/releases?status`; audit `release.decide` and `release.publish`
- [X] T044 [P] [US3] Implement `apps/admin/src/components/ValueRow.tsx` (value, unit, meaning, evidence, flags, accept/reject/unknown + note, no value input) with `apps/admin/src/test/ValueRow.test.tsx` covering conflict display of the current decision
- [X] T045 [US3] Implement `apps/admin/src/pages/Review.tsx`: all values for a run, decided/undecided counts, filter by flag, sends `expected_version`, refreshes a row on 409
- [X] T046 [US3] Implement `apps/admin/src/pages/Releases.tsx`: release list, submit for review, release decision (linked run), publish with an explicit "CI passed" attestation checkbox (plan.md known limitation) and licence warning, listing undecided values on refusal

**Checkpoint**: A draft can be reviewed and a release published from the console (SC-004, SC-005, SC-007)

---

## Phase 6: User Story 4 - Act on a stage: retry, cancel, rerun (Priority: P2)

**Goal**: Cancel, retry, rerun with other settings, compare two runs

**Independent Test**: Quickstart scenarios 8–9

### Tests for User Story 4

- [X] T047 [P] [US4] Extend `apps/api/test/runs.spec.ts`: cancel queued → `cancelled`; cancel running → `cancel_requested: true`; cancel terminal → 409; retry only from `failed`/`cancelled` (else 409) with same settings and `parent_run_id`; rerun with disallowed setting → 400; compare across different sources → 400; compare matches rows; audit rows written
- [X] T048 [P] [US4] Extend `workers/methodology-extractor/tests/test_stage_reporting.py`: cancel requested before a stage → remaining stages `skipped`, `finish(..., 'cancelled')`; a `cancelled` run is never overwritten by `finish`

### Implementation for User Story 4

- [X] T049 [US4] Add cancellation to the worker: `cancel_requested(run_id)` reading `extraction_runs.cancel_requested_at` in `workers/methodology-extractor/src/ingestion/pg_store.py`, checked before each stage in `pipeline.py`, raising a `Cancelled` exception handled in `runner.py` as `finish(run_id, 'cancelled')`; `finish` accepts `cancelled`
- [X] T050 [US4] Extend `apps/api/src/review/runs.controller.ts` with `POST /internal/runs/:id/cancel`, `/retry`, `/rerun` (new rows with `extraction_runs.parent_run_id`, settings validated via `settings.ts`, cancel sets `extraction_runs.cancel_requested_at` or status), and `GET /internal/runs/compare` matching candidates by kind, meaning, unit, conditions; audit `run.cancel`/`run.retry`/`run.rerun`
- [X] T051 [US4] Add Cancel/Retry/Rerun actions to `apps/admin/src/pages/RunPipeline.tsx` (rerun dialog offering allowed settings from `GET /internal/settings`, link to parent run) and create `apps/admin/src/pages/Compare.tsx` (side-by-side table, differences highlighted)

**Checkpoint**: Pipeline is interactive; published releases remain unchangeable

---

## Phase 7: User Story 5 - Configure extraction settings (Priority: P3)

**Goal**: Change defaults within allowed values, with history; only new runs affected

**Independent Test**: Quickstart scenarios 14–15

### Tests for User Story 5

- [X] T052 [P] [US5] Write `apps/api/test/settings.spec.ts`: GET returns values and allowed lists; PATCH subset updates and writes one `setting.change` audit per changed key with old/new; invalid value → 400 listing allowed values; an existing run's `settings` snapshot is unchanged after PATCH; `GET /internal/audit` filters by action/object

### Implementation for User Story 5

- [X] T053 [US5] Create `apps/api/src/review/settings.controller.ts`: `GET /internal/settings`, `PATCH /internal/settings` (validate via `settings.ts`, upsert `pipeline_settings.value`/`pipeline_settings.updated_at`, audit per changed key, one transaction); register in `review.module.ts`
- [X] T054 [P] [US5] Create `apps/api/src/review/audit.controller.ts`: `GET /internal/audit` with `action`, `object_type`, `object_id`, cursor pagination; register in `review.module.ts`
- [X] T055 [US5] Implement `apps/admin/src/pages/Settings.tsx` (form limited to allowed values, history from `/internal/audit?action=setting.change`) and an audit table component `apps/admin/src/components/AuditTable.tsx` used on Settings and run/source pages

**Checkpoint**: All five stories work independently

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T056 [P] Confirm `apps/api/src/openapi.ts` keeps every `/internal/*` and `/admin/auth/*` route out of the public document (coordinate with spec 002) and add an assertion to `apps/api/test/envelope.contract.spec.ts`
- [X] T057 [P] Document the console in `HANDOFF.md`: env vars, `pnpm --filter @travel-emissions/api run admin -- create`, worker `loop` command, console URL, CI attestation limitation
- [X] T058 [P] Update `infra/` (compose/env and `infra/README.md`) so the API image includes `apps/admin/dist` and the worker runs `ingestion.cli loop`
- [X] T059 Run `pnpm check` and worker `pytest`; fix failures
- [X] T060 Walk through quickstart.md scenarios 1–15 against the local stack and record results in the PR description

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup (Phase 1) → Foundational (Phase 2) → user stories
- US1 (Phase 3) needs Phase 2
- US2 (Phase 4) needs Phase 2; its console page links from US1's Runs page but its API and worker work do not need US1
- US3 (Phase 5) needs Phase 2 and a run in `review` (produced today by the worker `once` command, so US2 is not strictly required)
- US4 (Phase 6) needs US2 (pipeline page, worker reporting)
- US5 (Phase 7) needs `settings.ts` from US1 (T021)
- Polish after the stories you ship

### Within Each Story

Tests first (must fail) → worker/data → API endpoints → console pages.

### Parallel Opportunities

- Phase 1: T002, T003 alongside T001
- Phase 2: T006, T007, T012, T013, T014 together after T004–T005; T017, T018 once their code exists
- US1: T019, T020 together; T025, T026 together after T022–T023
- US2: T028, T029, T030 together; worker T031–T035 and API T036 in parallel streams; T037, T038 together
- US3: T040, T041 together; T044 alongside T042–T043
- Different stories can be staffed in parallel once Phase 2 is done (US1, US2, US3)

## Parallel Example: User Story 2

```text
Stream A (worker):  T028 → T031 → T032 → T033 → T034 → T035
Stream B (API):     T030 → T036
Stream C (console): T037 + T038 → T039 (after T036)
```

## Implementation Strategy

### MVP First

1. Phase 1 + Phase 2
2. US1 (upload, start run) + US2 (pipeline view): the console replaces scripts and file-reading
3. Stop and validate with quickstart 1–7

### Incremental Delivery

4. US3 review/approval → validate 10–13
5. US4 actions → validate 8–9
6. US5 settings → validate 14–15
7. Polish

## Notes

- `[P]` = different files, no dependency on unfinished tasks
- Every mutation writes its audit row in the same transaction as the change
- The console never computes domain state: stage status, run status, undecided counts all come from the API
- Commit after each task or logical group
