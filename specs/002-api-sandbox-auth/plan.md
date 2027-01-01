# Implementation Plan: API Sandbox Access Control

**Branch**: `002-api-sandbox-auth` | **Date**: 2027-01-01 | **Spec**: [spec.md](spec.md)

## Summary

Make the existing Scalar reference safe to expose in production (opt-in, public endpoints only,
same-origin, no stored or prefilled credentials) and convenient in development (prefilled and
persisted credentials, internal endpoints listed). Startup refuses dev prefill variables in
production. Decisions: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript (Node >=22), NestJS, `@scalar/nestjs-api-reference` 1.2.x
**Storage**: none (no migration)
**Testing**: vitest + supertest (`apps/api/test`), no DB needed for the new tests
**Constraints**: no LLM/calculation changes; surgical edits to `main.ts`, `app.ts`, `openapi.ts`, `config.ts`, `.env.example`, docs

## Constitution Check

- VIII Operable surfaces: reference locked, no credential embedded/stored in production. PASS
- Security (no secrets in source/logs, internal endpoints private): dev credentials only from local `.env`; startup error names variable, not value. PASS
- I/II/III (calc path, determinism, approvals): untouched. PASS

## Project Structure

```text
specs/002-api-sandbox-auth/   spec.md plan.md research.md quickstart.md tasks.md proofs/
apps/api/src/main.ts          mode selection (API_DOCS)
apps/api/src/app.ts           configureApp: locked | dev reference config
apps/api/src/openapi.ts       buildOpenApi({internal}) + security schemes
apps/api/src/common/config.ts refuse DEV_* in production
apps/api/test/sandbox.spec.ts new tests (all scenarios)
scripts/proof-sandbox.mjs     real-process proof run (curl against built server)
```

## Complexity Tracking

None.
