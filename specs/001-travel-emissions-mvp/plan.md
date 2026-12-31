# Implementation Plan: Travel Emissions Intelligence MVP

**Branch**: `001-travel-emissions-mvp` | **Date**: 2026-12-31 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification plus `docs/ARCHITECTURE.md` and `docs/PRD.md`.

## Summary

Deliver a methodology-driven travel emissions platform, flights first. Two planes:

- **Calculation plane** (NestJS/TypeScript modular monolith): validates requests, resolves airports and distance, dispatches to reviewed deterministic methodology implementations or an external provider adapter, records an immutable calculation record, returns item results plus a qualified total. No LLM on this path.
- **Methodology plane** (Python worker): registers sources, parses PDF/spreadsheets (OCR fallback), runs schema-constrained LLM extraction into **draft** packages with evidence, validates them, and hands them to human review. Approved releases are immutable YAML/JSON packages in a Git registry; CI (schema + golden tests) gates publication.

REST and an MCP adapter share one application calculation service. No emission factor or methodology rule is authored in this plan; all factor content is deferred to evidence-backed registry releases (Constitution IV).

## Technical Context

**Language/Version**: TypeScript 5.x on Node.js current LTS (API, MCP); Python 3.12 (worker)

**Primary Dependencies**: NestJS, Zod (shared schemas; see research R-02), `@nestjs/swagger` + Scalar, PostgreSQL driver/ORM (Drizzle or TypeORM, see R-03); Docling, pdfplumber, openpyxl/pandas, Tesseract, Pydantic + `jsonschema`, provider-neutral LLM adapter

**Storage**: PostgreSQL (operational metadata, calculation records, review state); Git-versioned YAML/JSON registry (approved packages); S3-compatible object storage (source files, extraction artifacts)

**Testing**: Vitest + fast-check (TypeScript); pytest + Hypothesis (Python); golden fixtures in shared package; contract tests against OpenAPI and JSON Schemas

**Target Platform**: Linux containers (Docker Compose locally, GitHub Actions CI); hosting provider undecided (PRD §11)

**Project Type**: web-service (API) + background worker + MCP adapter, pnpm monorepo

**Performance Goals**: calculation path independent of LLM latency; no published latency SLA in the MVP; latency is measured and recorded in the production-readiness review (T134)

**Constraints**: deterministic and reproducible results; approved releases only; no silent fallback; provider calls bounded by timeout and retries; no secrets in repo or logs

**Scale/Scope**: MVP: flights, 2 internal methodologies + 1 provider adapter, tens of items per request, single-digit-people review workflow

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Pre-research | Post-design |
|---|---|---|---|
| I. Split stack | API/MCP in TS+NestJS; extraction/parsing in Python; no cross-role logic | PASS | PASS (worker writes drafts only; API has no extraction code) |
| II. Deterministic | No LLM or formula evaluator in calc path; implementations are reviewed code | PASS | PASS (`ActivityCalculator` per methodology; registry carries data only) |
| III. Human-approved | Drafts separate from registry; approval + CI before publish; worker cannot publish | PASS | PASS (worker output = draft object; publish is CI-controlled PR merge) |
| IV. No invented data | No factor values in plan, schemas, or fixtures | PASS | PASS (contracts use placeholders only in docs; fixtures require cited source) |
| V. Provenance | Result records all versions, boundaries, references | PASS | PASS (`calculation_records` + result contract) |
| VI. Travel first, extensible | Activity-agnostic models; no logistics code | PASS | PASS (`activity_type` is data; flight is first calculator module) |
| VII. Test-gated, reuse-aware | Golden tests gate release; provider mocks; licenses reviewed | PASS | PASS (CI gates in structure; license status on source and release) |

No violations; Complexity Tracking not needed.

## Project Structure

### Documentation (this feature)

```text
specs/001-travel-emissions-mvp/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── openapi.yaml
│   ├── registry-release.schema.json
│   └── extraction-draft.schema.json
└── tasks.md             # created later by /speckit-tasks
```

### Source Code (repository root)

```text
apps/
├── api/                         # NestJS public + internal API
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── common/              # errors, ids, units, logging, auth guard
│   │   ├── calculations/        # request orchestration, aggregation, records, replay
│   │   ├── methodologies/       # registry loader, release lifecycle, dispatcher
│   │   ├── providers/           # external provider adapters (timeouts, retries)
│   │   ├── reference-data/      # airports, distance utility
│   │   ├── audit/
│   │   ├── review/              # internal source/extraction/release endpoints
│   │   └── health/
│   └── test/
└── mcp/                         # MCP adapter over the same calculation service
    └── src/

workers/
└── methodology-extractor/       # Python
    ├── src/{ingestion,parsers,extraction,validation,evidence,publishing}/
    └── tests/

packages/
├── contracts/                   # Zod schemas -> OpenAPI/JSON Schema; shared types
├── methodology-sdk/             # registry types, loader, validators
└── test-fixtures/               # golden fixtures (each cites its source)

registry/
├── schema/
└── flight/                      # populated only via approved releases
sources/manifests/
reference-data/airports/
tests/{contract,integration,golden}/
infra/{docker,compose}/
.github/workflows/
```

**Structure Decision**: Monorepo per `docs/ARCHITECTURE.md` §3, created incrementally as each task begins. Calculator implementations live in `apps/api/src/methodologies/implementations/flight/<method>/` and are added one reviewed module at a time.

## Phased Delivery

Delivery follows `docs/TASKS.md` Phases 0 to 11, executed in order as laid out in [tasks.md](./tasks.md) (each phase has an acceptance checkpoint). Phases 12 (other travel modes) and 13 (logistics) are outside this MVP.

**Gate G-1 (stop-and-ask)**: Phase 4 and any golden fixture cannot start until the user provides the exact source document(s), release, license terms, and published worked examples for the first methodology. Implementers MUST NOT supply factors or expected values (Constitution IV).

## Complexity Tracking

None. No constitution violations.
