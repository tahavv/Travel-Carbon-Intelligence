# Research & Decisions: Travel Emissions Intelligence MVP

Resolves the unknowns from the plan's Technical Context and the spec's deferred assumptions. Items marked **CONFIRM** are proposals the user should approve; they are not facts about external sources.

## R-01 Architecture shape

- **Decision**: NestJS modular monolith + one separately deployable Python worker; MCP as a thin adapter in the same monorepo.
- **Rationale**: Constitution I; ARCHITECTURE §2. Fewer moving parts, one calculation service for REST and MCP.
- **Alternatives**: Microservices (rejected: no scaling evidence); Python-only (rejected by constitution).

## R-02 Schema/validation library

- **Decision**: Zod schemas in `packages/contracts` as the single source; generate JSON Schema/OpenAPI from them; Python validates the same JSON Schemas (Pydantic models generated or hand-mirrored and checked by a contract test).
- **Rationale**: ARCHITECTURE allows DTOs+class-validator *or* Zod; discriminated unions per activity/methodology are simpler in Zod, and one schema source avoids drift across runtimes.
- **Alternatives**: class-validator DTOs (weaker union support, decorator-bound); hand-written OpenAPI (drift risk).

## R-03 Database access

- **Decision**: PostgreSQL with SQL migrations; a typed query layer (Drizzle preferred) over a heavy ORM. JSONB for input/result snapshots.
- **Rationale**: Few tables, immutable records, explicit constraints; migrations stay reviewable SQL.
- **Alternatives**: TypeORM/Prisma (acceptable; more abstraction than needed).
- **Verify before use**: exact library versions pinned at project setup from the package registry, not from this document.

## R-04 Registry as source of truth

- **Decision**: Approved releases are YAML/JSON packages in Git under `registry/`. PostgreSQL `methodology_releases` mirrors metadata and status for querying; the Git package content is authoritative and its hash is stored. The API loads packages read-only at startup/refresh and verifies the hash.
- **Rationale**: Reviewable diffs, immutability via history, CI-controlled publication (ARCHITECTURE §2.1, §13).
- **Alternatives**: DB-only registry (loses diff review); object storage (no review workflow).

## R-05 Calculator interface

- **Decision**: Per-methodology `ActivityCalculator<TInput>` modules, selected by `implementation_key`. Registry data supplies factors/parameters only. No expression evaluator. Result contract carries boundary metadata with `unknown` allowed.
- **Rationale**: Constitution II; ARCHITECTURE §6.3.
- **Alternatives**: Generic formula DSL (rejected: unsafe, cannot faithfully model methodologies).

## R-06 Item-level error model and aggregation

- **Decision**: Request envelope errors (not an object, missing/empty/oversized `items`) return HTTP 400/401/429 with a machine code. An item that fails its own validation (missing or unknown `type`, missing `methodology`, bad fields) is an item-level `failed` result with `INVALID_INPUT` and does not stop other items (resolves analysis finding A1); otherwise HTTP 200 with per-item `status` (`success|unsupported|unavailable|failed`). Total is `compatible`, `partial`, or `incompatible`/omitted with a list of excluded item ids. Totals require identical unit, gas basis, lifecycle scope, and non-CO₂ treatment **and** known (non-`unknown`) values.
- **Rationale**: Spec FR-005, US3; ARCHITECTURE §7.3.
- **Alternatives**: Fail whole request on any item failure (hides valid results).

## R-07 Persistence and replay

- **Decision (CONFIRM)**: Persist every calculation record by default (inputs, versions, result) so replay (FR-024) always works; retention period and deletion policy to be set before public launch. Replay returns the stored immutable result; resubmission with pinned versions recomputes and compares.
- **Rationale**: Replay requires records; PRD §11 leaves this open.
- **Alternatives**: Persist only on `include_audit`/opt-in (cheaper, but breaks replay for the default case).

## R-08 Flight scope in first milestone

- **Decision (CONFIRM)**: Direct (single-leg) flights in the first methodology; the item schema models `legs[]` from the start with exactly one leg accepted until a methodology defines multi-leg handling. Multi-leg returns `UNSUPPORTED_INPUT_COMBINATION`.
- **Rationale**: Extensible schema, minimal first scope (spec assumption).
- **Note**: `docs/ARCHITECTURE.md` §7.1 shows top-level `origin`/`destination`; this contract deliberately uses `legs[]` so multi-leg needs no breaking change.
- **Alternatives**: Multi-leg now (needs methodology-specific rules not yet sourced).

## R-09 Airport reference data

- **Decision**: OurAirports as the candidate dataset, loaded into a versioned reference-data release with manifest (source URL, retrieval date, checksum). **License and attribution must be verified and recorded before use.**
- **Rationale**: ARCHITECTURE §8.
- **Alternatives**: Commercial dataset (cost/terms unknown).

## R-10 Distance

- **Decision**: Shared great-circle utility (haversine-style) returning raw distance; methodology implementations apply their own uplift/adjustment only if their source defines it; both values go to audit.
- **Rationale**: Constitution II/V; ARCHITECTURE §8.
- **Alternatives**: Single global uplift (rejected: not universal).

## R-11 Extraction pipeline

- **Decision**: Stages register → parse → segment → extract → ground → validate → cross-check → review. Docling for layout, pdfplumber for targeted tables, openpyxl/pandas for sheets, Tesseract with vision-model fallback only for image pages. LLM access through a provider-neutral adapter using JSON-Schema structured output; prompts and schemas versioned. Worker input/output via object storage artifacts plus Postgres `extraction_runs` rows; invoked from a queue table polled by the worker (no extra broker at MVP).
- **Rationale**: Offline/async; simple ops.
- **Alternatives**: Redis/Rabbit queue (add only if polling proves insufficient).
- **Evidence rule**: any value lacking an evidence reference fails validation; the model prompt forbids inference and requires an `inferred: true` flag when interpreting.

## R-12 Review and publication workflow

- **Decision**: Worker writes a draft package + HTML/Markdown review report to object storage and opens (or prepares) a Git PR branch under `registry/`. Reviewer edits, CI runs schema + golden tests, merge = approval + publish. `/internal` endpoints expose status and record `review_decisions` but publication remains CI/PR-controlled.
- **Rationale**: PRD §5.5; ARCHITECTURE §13.
- **Alternatives**: Custom review UI (deferred).

## R-13 External provider (TIM)

- **Decision**: Adapter behind a `ProviderAdapter` port with timeout, bounded retries with backoff, and circuit-style failure mapping to `unavailable`. **Blocked until** current API terms, availability, coverage, and attribution/license implications are reviewed and recorded. Tests use recorded/mocked responses only.
- **Alternatives**: Reimplement TIM (rejected by PRD non-goals).

## R-14 Authentication and rate limiting

- **Decision (CONFIRM)**: API keys (hashed at rest) per client with per-key rate limits; `/internal/*` restricted by separate credentials/network policy. Tenant model deferred; `api_clients` table created at hardening phase only.
- **Alternatives**: OAuth2 client credentials (later if integrators need it).

## R-15 Testing strategy

- **Decision**: Unit + property (Vitest/fast-check; pytest/Hypothesis); golden tests whose fixtures each carry `source_id`, locator, expected value, tolerance rationale; contract tests validate responses against OpenAPI and registry/draft JSON Schemas in CI; mocked-provider integration tests; extraction gold-set evaluation.
- **Rule**: a golden fixture without a cited published source is rejected by CI (Constitution IV).

## R-16 Observability and idempotency

- **Decision**: Structured logs with `calculation_id`, `request_id`, versions, outcome; no raw secrets. Optional `Idempotency-Key` header supported for POST /v1/calculations.

## Open items needing user input (stop-and-ask)

1. Exact first methodology (ADEME vs DEFRA), release, source files, reuse terms, worked examples. (Gate G-1)
2. TIM terms and availability.
3. Approve CONFIRM items R-07, R-08, R-14.
4. Hosting/object-storage provider.
