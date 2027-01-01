# Quickstart: Validate the Admin Pipeline Console

Proves stories US1–US5 end to end on a local stack. Contracts: [admin-api.md](./contracts/admin-api.md),
[worker-stage-reporting.md](./contracts/worker-stage-reporting.md). Data: [data-model.md](./data-model.md).

## Prerequisites

- Local stack per `HANDOFF.md` (Node 22, pnpm 10, Docker, Python 3.12 worker venv).
- `.env` additions (uncommitted): `ADMIN_CONSOLE=on`,
  `EXTRACTION_MODELS=stub-model,<real model>`, `EXTRACTION_PROMPT_VERSIONS=<current prompt version>`.
- Stub LLM for deterministic runs: `node scripts/stub-llm-server.mjs` and point `LLM_*` at it.

## Setup

```bash
pnpm db:up && pnpm db:migrate
pnpm --filter @travel-emissions/api run admin -- create --email you@example.test --name "Your Name"   # prompts for password
pnpm --filter @travel-emissions/admin build
pnpm dev                                                             # API + console at http://localhost:3000/admin
cd workers/methodology-extractor && PYTHONPATH=src .venv/Scripts/python -m ingestion.cli loop   # polling worker
```

## Scenarios

| # | Story | Steps | Expected |
|---|---|---|---|
| 1 | Access | Open `/admin` signed out; call `GET /internal/runs` with no cookie/token | Login page; `401` |
| 2 | US1 | Log in, upload `workers/methodology-extractor/defra-air-excerpt.xlsx` with metadata | Listed with checksum; audit `source.upload` |
| 3 | US1 | Upload the same file again | Duplicate notice linking existing source, no new row |
| 4 | US1 | Upload a `.exe` renamed `.pdf`; upload with empty title | Refused, message names the problem |
| 5 | US1/US2 | Start a run; open it | Run `queued` with settings snapshot, then stages turn running/succeeded within 5 s of change, logs stream |
| 6 | US2 | Open Extract stage | Model, prompt version, request/response bodies, duration; no key/token visible |
| 7 | US2 | Stop the stub LLM, start a run | Extract `failed` highlighted with error; validate/draft `skipped` |
| 8 | US4 | Stop worker, start run, cancel it; restart worker | Run `cancelled`, worker never processes it; worker shows unavailable while stopped |
| 9 | US4 | Retry the failed run from #7 (stub back up); rerun #5 with another prompt version; compare | New runs linked by parent; compare table shows matching values |
| 10 | US3 | On a run in Review, decide every value | Each decision shows your name, `human`, time; run becomes approved/rejected after last one |
| 11 | US3 | Two browser sessions decide same value | Second gets conflict showing current decision |
| 12 | US3 | Release approve decision referencing a run with undecided values | `409`, undecided listed |
| 13 | US3 | Publish a release in review with CI passed and licence approved | Release `approved`, approved_by = your name; publish stage `succeeded` on the run |
| 14 | US5 | Change default prompt version; start run; view settings history | New run uses new value; running run unchanged; history shows old/new, who, when |
| 15 | US5 | PATCH a model not in `EXTRACTION_MODELS` | `400` listing allowed values |

## Automated checks

```bash
pnpm check                                             # format, lint, typecheck, all TS tests, build
cd workers/methodology-extractor && PYTHONPATH=src .venv/Scripts/python -m pytest
```

Must include passing specs for: guard (token / cookie / none), login rate limit, redaction, each
endpoint's 400/404/409 paths, value-decision version conflict, cancel-not-overwritten, publish refusal
with undecided values, settings allow-list; worker stage writes, cancel check, claim limit.
