# Quickstart: Validation Scenarios

Run/validate guide only. Contracts: [openapi.yaml](./contracts/openapi.yaml). Data: [data-model.md](./data-model.md). Implementation details belong to `tasks.md`.

## Prerequisites

- Docker + Docker Compose, Node.js LTS with pnpm, Python 3.12.
- `.env` copied from `.env.example` (no secrets committed).
- **A methodology release approved from user-supplied sources.** Until Gate G-1 is cleared, scenarios S1, S2 and S6 MUST NOT be run: they need real methodology data. Only structural scenarios (S3, S4, S5, S7 envelope behavior, S8 registry/approval states, S11) may run, using a fixture with `factors: []` and test doubles that return structural markers only. No numeric emission values, real-looking or otherwise, may appear in fixtures or doubles (constitution Principle IV).

## Setup

```bash
docker compose up -d            # PostgreSQL, object storage
pnpm install && pnpm db:migrate
pnpm --filter api start:dev
```

## Scenarios

| # | Story | Steps | Expected |
|---|---|---|---|
| S1 | US1 | POST `/v1/calculations` with a supported flight and explicit methodology | `status: success`, methodology + release + implementation version present, distance in km |
| S2 | US1 | Submit a published worked example (fixture with cited source) | Within documented tolerance |
| S3 | US1 | Omit `methodology` on one of two items | That item `failed` with `INVALID_INPUT`; the other item still calculated. Missing `items` array: `400 INVALID_INPUT` |
| S4 | US1 | Unknown airport code | Item `failed`, `REFERENCE_DATA_NOT_FOUND`, no number |
| S5 | US1 | Input unsupported by methodology (e.g. multi-leg in first milestone) | Item `unsupported`, `UNSUPPORTED_INPUT_COMBINATION`, no fallback |
| S6 | US2 | Same request with `include_audit: true`, then GET `/v1/calculations/{id}` | Audit lists factor/source references; stored result identical |
| S7 | US3 | Three items: supported, unsupported, incompatible boundary | Per-item outcomes; total `partial`/`incompatible` (or `none_summable` when nothing can be added) with excluded ids |
| S8 | US4 | GET `/v1/methodologies`, pin a release; request unknown and unapproved release | Pinned release used; errors `METHODOLOGY_VERSION_NOT_FOUND` / `METHODOLOGY_NOT_APPROVED` |
| S9 | US5 | Provider adapter against mock: success, timeout, 5xx | Labelled provider result; `unavailable` on failure; no substitution |
| S10 | US6 | Register a source, run extraction on gold-set pages, inspect draft + report | Every candidate has evidence; missing data = unknown; flags raised |
| S11 | US6 | Attempt to calculate against a draft release | `METHODOLOGY_NOT_APPROVED` |
| S12 | US6 | Open registry PR with a failing golden test | CI blocks publish |
| S13 | US7 | Same request via MCP adapter and REST | Identical result |

## Test commands

```bash
pnpm test                       # unit + property (TypeScript)
pnpm test:contract              # responses vs OpenAPI; registry/draft vs JSON Schemas
pnpm test:golden                # fails if any fixture lacks a cited source
pytest workers/methodology-extractor
pnpm lint:registry              # rejects placeholder tokens in approved releases
```

## Stop conditions

If any scenario needs a factor, expected value, or boundary claim that is not in a user-supplied, cited source: stop and ask. Do not invent it.
