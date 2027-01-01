# Research: Admin Pipeline Console

All Technical Context unknowns resolved below. Each entry: Decision / Rationale / Alternatives.

## R1. Console application shape

- **Decision**: Single-page app in `apps/admin` (React 19 + Vite, TypeScript), built to static files
  and served by the NestJS API under `/admin` on the same origin. No server-side rendering, no
  separate backend.
- **Rationale**: Constitution VIII: console is a client over the API, not a third runtime. Same origin
  removes CORS and lets a `SameSite=Strict` cookie carry the session. React + Vite is the most common
  pairing with the fewest moving parts; pnpm workspace already includes `apps/*`.
- **Alternatives**: Next.js (adds a Node server runtime = third runtime, rejected); server-rendered
  Nest views (poor fit for live pipeline view); separate origin (needs CORS + token storage in JS).

## R2. Pipeline flow visualization

- **Decision**: Plain CSS horizontal stepper of the 7 fixed stages with status colors; selecting a
  stage opens a detail panel (logs + details). No graph library.
- **Rationale**: The flow is linear and fixed (Upload → Parse → Extract → Validate → Draft → Review →
  Publish). A graph/canvas library adds weight for no layout benefit.
- **Alternatives**: React Flow / xyflow (useful only for branching DAGs; revisit if cross-check or
  segmentation become parallel branches).

## R3. Live updates (SC-002: within 5 s)

- **Decision**: Client polling every 2 s while a run is active: `GET /internal/runs/:id` (stages) and
  `GET /internal/runs/:id/logs?after=<seq>` (incremental). Polling stops when the run is terminal.
- **Rationale**: Meets 5 s with margin; no long-lived connections, works behind any proxy, same auth
  and error handling as every other endpoint. Admin user count is tiny.
- **Alternatives**: SSE (Nest `@Sse` + rxjs already installed; upgrade path if admins or runs grow);
  WebSocket (bidirectional not needed); Postgres LISTEN/NOTIFY (extra plumbing for same result).

## R4. Admin identity and sessions

- **Decision**: Local admin accounts in Postgres (`admin_users`), password hashed with Node
  `crypto.scrypt` (no new dependency), accounts created by a CLI (same pattern as
  `apps/api/src/common/auth/keys-cli.ts`). Login issues a random 32-byte session token; only its
  SHA-256 hash is stored (`admin_sessions`), sent as `HttpOnly; Secure; SameSite=Strict` cookie,
  12 h absolute expiry, logout deletes it.
- **Rationale**: Decisions must name the approver (Constitution III); the shared `INTERNAL_API_TOKEN`
  cannot. No identity provider exists in the project yet (PRD open decision on auth/tenant model), so
  SSO would block the feature. Hashed-at-rest tokens mirror how API keys are already stored.
  SameSite=Strict + same origin + JSON-only bodies covers CSRF for this console.
- **Alternatives**: OIDC SSO (preferred later; the guard isolates this so it can be swapped);
  JWT in localStorage (XSS-exposed, no server revocation); reuse API keys for admins (mixes customer
  and operator credentials).

## R5. Authorizing internal endpoints for both machines and admins

- **Decision**: Replace `InternalAuthGuard` on `/internal/*` with `InternalAccessGuard` accepting
  either the existing `x-internal-token` (scripts, CI, delegated AI approver) or a valid admin session
  cookie. The request carries `actor = { kind: 'admin', id, name } | { kind: 'service' }`. When the
  actor is an admin, reviewer identity is taken from the session and any body `reviewer` is ignored.
- **Rationale**: One set of endpoints and one rule path (FR-002); existing scripts keep working.
- **Alternatives**: Separate `/admin-api/*` endpoints (duplicated rules, rejected).

## R6. Recording stages and logs from the Python worker

- **Decision**: Worker writes stage transitions and log lines to Postgres through `PgStore`
  (`extraction_run_stages`, `extraction_run_logs`). `run_on_file` gets a `report(stage, status,
  details)` / `log(stage, level, msg)` callback; stages Parse, Extract, Validate, Draft are reported by
  the worker, Upload by the API at run creation context (source already registered), Review and
  Publish derived from review state. LLM request/response bodies go to object storage at
  `extractions/<run>/llm/NNN-{request,response}.json` (the existing `LLM_TRACE_DIR` wrapper format),
  keys stored in the Extract stage details.
- **Rationale**: Reuses the existing DB connection and trace wrapper; API renders stored state
  (Constitution VIII) instead of inferring. Large bodies stay out of Postgres.
- **Alternatives**: Worker pushes to an API endpoint (new auth path for worker, rejected); logs as
  files only (console cannot read the worker's disk).

## R7. Secret redaction

- **Decision**: Redact at read time in the API, one function applied to every log line and LLM body
  returned by `/internal/runs/*`: patterns for `Authorization`/`x-api-key`/`x-internal-token` header
  values, `sk-`/`sk-ant-` style keys, `Bearer <token>`, and the literal values of configured secret env
  vars (`INTERNAL_API_TOKEN`, LLM API key vars). The worker never logs request headers.
- **Rationale**: Single enforcement point for everything shown (FR-009, SC-006); covers old data too.
- **Alternatives**: Redact at write in Python only (second implementation, misses future writers).

## R8. Cancellation

- **Decision**: New run status `cancelled`. API sets it for `queued` runs directly and for `running`
  runs marks `cancel_requested_at`; the worker checks between stages and stops, finishing as
  `cancelled`. `PgStore.finish` refuses to overwrite a `cancelled` run; cancelled runs cannot receive
  value decisions.
- **Rationale**: Cooperative stop is safe (no half-written artifacts); LLM call in flight simply
  completes and is discarded.
- **Alternatives**: Kill the process (loses other runs, no recorded state).

## R9. Per-value review vs existing release-level approval

- **Decision**: Add `value_decisions` (one row per run × candidate_id, accept/reject/unknown, with
  approver, approver_type, checks, note, version). A run moves `review → approved|rejected` only when
  every candidate is decided (approved if ≥1 accepted, else rejected). Existing release flow
  (`ApprovalService`: submit-review → decision → publish) stays the only way a release becomes
  approved; `recordDecision(approve)` additionally refuses when the referenced extraction run still has
  undecided values. `review_decisions` gains `approver_type` and `checks` columns so release-level
  decisions also satisfy Constitution III.
- **Rationale**: Spec wants per-value decisions; Constitution III wants approval recorded before a
  release and names/type/checks. Turning accepted values into registry YAML stays the existing PR/CI
  path (ApprovalService comment: "the PR/CI gate stays the way releases are published"); the console
  does not write registry files.
- **Alternatives**: Console writes registry YAML and opens a PR (large, separate feature; deferred);
  only release-level decisions (fails spec US3).

## R10. Concurrent decisions (FR-017)

- **Decision**: Optimistic concurrency: `value_decisions.version`; client sends `expected_version`
  (0 for first decision); mismatch → 409 `STATE_CONFLICT` with the current decision.
- **Alternatives**: Row locks held across UI time (impossible over HTTP).

## R11. Pipeline settings and allowed values

- **Decision**: `pipeline_settings(key, value jsonb)` with four keys: `default_model`,
  `default_prompt_version`, `ocr_enabled`, `max_parallel_runs`. Allowed models and prompt versions
  come from API env `EXTRACTION_MODELS` and `EXTRACTION_PROMPT_VERSIONS` (comma lists) so the console
  only offers values the worker is configured for. On run creation the API snapshots effective
  settings into `extraction_runs.settings`; the worker uses that snapshot (FR-019). `max_parallel_runs`
  is enforced in `PgStore.claim_next` (claim only while `running` count < setting).
- **Rationale**: Settings apply to new runs only by construction; no cross-runtime config file.
- **Alternatives**: Worker reads env only (console could not change anything); settings file in repo
  (needs deploy per change).

## R12. Audit history (FR-020)

- **Decision**: `admin_audit_log(actor, action, object_type, object_id, details jsonb, at)` written in
  the same transaction as each console-reachable mutation. Settings history = audit entries with
  `action = 'setting.change'` (old/new in details).
- **Alternatives**: Separate history table per entity (more tables, same information).

## R13. Worker availability (edge case)

- **Decision**: Worker upserts `worker_heartbeats(worker_id, seen_at)` each poll loop; API reports
  worker `available` if any heartbeat < 30 s old. Queued runs show their wait time.
- **Alternatives**: Infer from last log line (wrong when queue is empty).

## R14. Testing

- **Decision**: API: Vitest + supertest specs in `apps/api/test` (auth, guard, each endpoint's
  validation/error paths, redaction, concurrency, cancel, publish refusal). Worker: pytest for stage
  reporting, cancel check, finish refusal, claim limit. Console: Vitest + Testing Library for stage
  stepper state mapping and decision conflict handling; one Playwright smoke (login → upload → run
  view) is optional and deferred unless flaky-free locally.
- **Rationale**: Constitution VII and VIII gates (endpoint authorization and error paths tested).

## Implementation decisions (finish pass)

Decided directly from PRD + constitution (no user input).

- **Migration numbers**: 1000000000010 (admin-auth) and 1000000000011 (pipeline-console), not 05/06 (002 owns 05–09). References to 05/06 in plan/tasks/contracts mean these.
- **LLM body endpoint**: returns `{n, part, total_chars, offset, body, next_offset}`, paged by characters, redacted on read.
- **Submit-for-review** is audited as `release.decide` with `details.step='submit_for_review'`.
- **Login limiter** counts every attempt (10 per 15 min), not only failures.
- **Rerun** merges parent settings with overrides; allowed from any non-queued/running status.
- **Internal rate limit default** raised 60→600/min: console polling exceeded 60.
- **Large JSON body** parser applies only to `POST /internal/sources`; all else keeps 100kb.
- **Draft stage** = storing artifacts. Release `approve` is 409 while undecided values exist; a run with no draft has none, so it passes.
- **Old guard**: `review/internal-auth.guard.ts` is unreferenced but could not be deleted (tool safety block). Delete in follow-up.
- **SC-004** proven with a synthetic 50-value draft decided via API; no real LLM used (stub server).
