# Tasks: API Sandbox Access Control

**Input**: spec.md, plan.md, research.md. Tests first (TDD). `[P]` = parallel-safe.
Paths relative to repo root. Tests: `apps/api/test/sandbox.spec.ts`.

## Phase 1: Setup

- [X] T001 Link node_modules into the worktree (junctions); baseline `pnpm --filter @travel-emissions/api test` green
- [X] T002 [P] Create `specs/002-api-sandbox-auth/proofs/` for run evidence

## Phase 2: Foundational

- [X] T003 `apps/api/src/openapi.ts`: `buildOpenApi({internal})`, add `securitySchemes` (`apiKey` http bearer, `internalToken` header `x-internal-token`), `servers:[{url:'/'}]`; dev variant lists `/internal/*` paths. Default call unchanged-compatible (FR-002, FR-007)

## Phase 3: US1 Locked production reference (P1) MVP

- [X] T004 [US1] Failing tests in sandbox.spec.ts: prod doc has no `/internal` path (sc1); `/v1/calculations` from reference w/o key => 401 standard error (sc2); locked HTML has `persistAuth:false`, no prefilled token, no servers override, no proxy (sc4/5); edge: revoked-key/internal path refused like any client
- [X] T005 [US1] `apps/api/src/app.ts`: `configureApp` option `locked` => locked Scalar config, public document only (FR-002..005)
- [X] T006 [US1] `apps/api/src/main.ts`: `docs = NODE_ENV!=='production' || API_DOCS==='on'`, `locked = NODE_ENV==='production'` (FR-001)
- [X] T007 [US1] DB-backed tests (skipIf no DATABASE_URL): valid key via reference path => 200 + record stored; same result as plain request (sc3); rate limit 429 (edge)

## Phase 4: US2 Dev credentials (P2)

- [X] T008 [US2] Failing tests: dev HTML contains prefilled key/token from `DEV_API_KEY`/`DEV_INTERNAL_TOKEN`, `persistAuth:true`, internal paths listed; empty/unset => no prefill, still works
- [X] T009 [US2] `app.ts`: dev config with `authentication.securitySchemes` prefill + persistAuth (FR-006, FR-007)
- [X] T010 [P] [US2] `.env.example`: document `DEV_API_KEY`, `DEV_INTERNAL_TOKEN`, `API_DOCS`

## Phase 5: US3 Unsafe config refused (P3)

- [X] T011 [US3] Failing tests: `assertProductionConfig` names `DEV_API_KEY`/`DEV_INTERNAL_TOKEN` without value; empty value passes; docs disabled => `/docs` and `/openapi.json` 404
- [X] T012 [US3] `apps/api/src/common/config.ts`: refuse DEV_* when non-empty (FR-008/009)

## Phase 6: Polish

- [X] T013 [P] README + ADR 0006 note (docs section) for new variables
- [X] T014 `scripts/proof-sandbox.mjs`: real built server, prod/dev modes, curl-style requests, startup failure; save outputs to `proofs/`
- [X] T015 `pnpm check` green; write `proofs/README.md` mapping every scenario/SC to evidence; tick checklist

## Dependencies

T003 -> T004..; T004->T005->T006->T007; T008->T009; T011->T012; T014,T015 last.
