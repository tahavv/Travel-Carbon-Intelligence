# Implementation Plan: Admin Pipeline Console

**Branch**: `003-admin-pipeline-console` | **Date**: 2027-01-01 | **Spec**: [spec.md](./spec.md)

## Summary

A web console for admins to upload sources, start/cancel/retry/rerun extraction runs, watch each run
as a 7-stage pipeline with live logs and LLM inputs/outputs, decide each proposed value, publish
releases through the existing approval gate, and change pipeline settings with an audit trail.
Approach: React SPA in `apps/admin` served same-origin by the NestJS API; all actions via
`/internal/*` endpoints guarded by either the existing internal token or a new per-admin session;
the Python worker records stage status and logs in Postgres; the console polls stored state.

## Technical Context

**Language/Version**: TypeScript 6 / Node 22 (API, console); Python 3.12 (worker)

**Primary Dependencies**: NestJS 12, pg, zod (existing); React 19 + Vite + React Router (new,
`apps/admin` only); psycopg (existing worker); Node `crypto.scrypt` for passwords (no new dep)

**Storage**: PostgreSQL (new tables + columns, see data-model.md); S3-compatible object storage for
LLM request/response bodies (existing)

**Testing**: Vitest + supertest (API), Vitest + Testing Library (console), pytest (worker)

**Target Platform**: Linux server (Docker Compose locally); desktop evergreen browsers

**Project Type**: Web application (existing API + worker, new SPA client)

**Performance Goals**: Stage/log updates visible ≤ 5 s (2 s polling); run list and detail load ≤ 1 s
for 1,000 runs

**Constraints**: Same origin; no secrets in responses; console holds no domain logic; worker never
publishes; no change to the calculation path

**Scale/Scope**: < 10 admins, tens of runs/day, drafts ≤ 400 blocks / ~100 candidates; ~8 screens
(login, sources, source detail, runs, run pipeline, review, releases, settings/audit)

## Constitution Check

*GATE: checked before Phase 0 and re-checked after Phase 1 design.*

| Principle | Gate | Status |
|---|---|---|
| I. Split stack | Console is a TS client only; extraction stays in Python; no calc or extraction code in console or new API endpoints | PASS |
| II. Deterministic calculations | No change to calculation modules or dispatch; no LLM in calc path | PASS |
| III. Recorded approval | Value and release decisions record approver, human/AI type, checks; approval is a separate step from extraction; worker cannot reach `approved`; release approval only via `ApprovalService`; published releases immutable | PASS (adds `approver_type`, `checks` to `review_decisions` to close an existing gap) |
| IV. No invented data | Console cannot enter replacement values or edit prompts; unknown is an explicit decision | PASS |
| V. Provenance | Run records settings snapshot, model, prompt version, parent run; stage details reference LLM bodies | PASS |
| VI. Travel first | No logistics code; stage model is activity-agnostic | PASS |
| VII. Test-gated | Endpoint validation/error-path specs, worker pytest; no new methodology data | PASS |
| VIII. Operable surfaces | API-only actions, stored per-stage state, redaction, audited settings that cannot alter releases or calc path | PASS |
| Security constraints | Sessions hashed at rest, HttpOnly/SameSite=Strict cookie, login rate limit, CSP, internal endpoints private, uploads validated by existing `decodeUpload` | PASS |

Known limitation carried over (not introduced): `publish` trusts the caller's `ci_status`. The
console shows it as an explicit admin attestation next to the CI link; automating CI status is out of
scope.

**Post-design re-check**: PASS; design adds no violations. Complexity Tracking not needed.

## Project Structure

### Documentation (this feature)

```text
specs/003-admin-pipeline-console/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── admin-api.md
│   └── worker-stage-reporting.md
└── tasks.md              # /speckit-tasks
```

### Source Code (repository root)

```text
apps/api/
├── migrations/
│   ├── 1000000000005_admin-auth.sql          # admin_users, admin_sessions, admin_audit_log
│   └── 1000000000006_pipeline-console.sql    # stages, logs, value_decisions, settings, heartbeats, run/decision columns
├── src/
│   ├── admin/                                # new module
│   │   ├── auth.controller.ts                # /admin/auth/login|logout|me
│   │   ├── admin-session.ts                  # scrypt hash/verify, session create/lookup
│   │   ├── admin-cli.ts                      # create/disable admin (pnpm run admin)
│   │   ├── audit.ts                          # writeAudit(tx, …)
│   │   ├── static.ts                         # serve apps/admin/dist at /admin when ADMIN_CONSOLE=on
│   │   └── admin.module.ts
│   ├── review/
│   │   ├── internal-access.guard.ts          # replaces internal-auth.guard.ts: token OR session → req.actor
│   │   ├── runs.controller.ts                # list/detail/logs/llm/cancel/retry/rerun/compare
│   │   ├── values.controller.ts              # values list + decision PUT
│   │   ├── settings.controller.ts            # GET/PATCH settings
│   │   ├── audit.controller.ts
│   │   ├── redact.ts
│   │   ├── sources.controller.ts             # + list/detail
│   │   ├── extractions.controller.ts         # + settings snapshot
│   │   ├── releases.controller.ts            # + list, actor-based reviewer
│   │   ├── approval.service.ts               # + undecided-values check, approver_type/checks
│   │   └── object-storage.ts                 # + get(key)
│   └── app.ts                                # mount static console
└── test/
    ├── admin-auth.spec.ts
    ├── runs.spec.ts
    ├── values.spec.ts
    ├── settings.spec.ts
    └── redact.spec.ts

apps/admin/                                   # new SPA
├── package.json  vite.config.ts  index.html
└── src/
    ├── api.ts                                # fetch wrapper, credentials: same-origin, error envelope
    ├── pages/ Login, Sources, SourceDetail, Runs, RunPipeline, Review, Releases, Settings
    ├── components/ StageStepper, StagePanel, LogView, LlmBody, ValueRow, AuditTable
    └── test/ StageStepper.test.tsx, ValueRow.test.tsx

workers/methodology-extractor/src/
├── ingestion/
│   ├── pg_store.py                           # claim limit + settings, heartbeat, stage_start/end, log, cancel check, finish guard
│   ├── runner.py                             # pass reporter into pipeline; cancelled outcome
│   ├── pipeline.py                           # report stages around parse/extract/validate/draft
│   └── cli.py                                # + `loop` command (poll with heartbeat)
└── extraction/llm_client.py                  # trace wrapper writes to object storage per run
workers/methodology-extractor/tests/
└── test_stage_reporting.py
```

**Structure Decision**: Existing monorepo (`apps/*`, `workers/*`) plus one new workspace package
`apps/admin`. New API code sits in a new `admin` module (auth, audit, static) and the existing
`review` module (pipeline, review, settings endpoints) to keep one rule path per Constitution VIII.

## Delivery order

1. Migrations + guard + admin auth + audit (unblocks everything; scripts keep working via token).
2. Worker stage reporting + `loop` + cancel check (US2 data).
3. Runs/logs/llm endpoints + redaction; console Login, Sources, Runs, RunPipeline (US1, US2 = MVP view).
4. Values + release changes; console Review, Releases (US3).
5. Cancel/retry/rerun/compare (US4).
6. Settings + audit views (US5).

## Complexity Tracking

No constitution violations to justify.
