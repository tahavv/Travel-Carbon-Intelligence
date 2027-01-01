# Proofs: 002 API sandbox access control

Evidence files: `run.log` (real built server, real HTTP, Postgres), `sandbox-tests.log` (vitest verbose, DB-backed),
`check.log` (lint, registry, typecheck, all tests, build). Regenerate: `pnpm --filter @travel-emissions/api build && node scripts/proof-sandbox.mjs`.

| Spec item | Evidence |
|---|---|
| US1-1 public endpoints only | run.log "US1-1"; test sc1/FR-002 |
| US1-2 no key => standard 401 | run.log "US1-2"; test sc2/edge |
| US1-3 valid key = ordinary call, recorded | run.log "US1-3" (200, records=1); DB test sc3 (same body, 2 records) |
| US1-4 no server/config change offered | run.log "US1-4" (config keys printed); test sc4/sc5 |
| US1-5 / SC-003 nothing stored/prefilled | run.log "US1-5/SC-003"; `persistAuth:false`, no `authentication` |
| US2-1..4 / SC-002 dev prefill, persist, internal listed | run.log "US2-*", "SC-002" (200 with prefilled key and token) |
| US3-1 / SC-004 startup refusal | run.log "US3-1" (exit=1, names variable, value absent) |
| US3-2 disabled => 404 | run.log "US3-2" |
| Edges: revoked, internal by hand, rate limit, empty DEV_* | run.log "edge"; DB test edge |
| SC-001 | run.log US1-1/US1-2 (0 internal paths, unauthenticated refused) |

Not browser-verified: that Scalar's UI actually shows the prefilled fields and keeps typed values across
reload (asserted on the served configuration: `authentication.securitySchemes`, `persistAuth`).
