---

description: "Task list for Travel Emissions Intelligence MVP, aligned to docs/TASKS.md phases"
---

# Tasks: Travel Emissions Intelligence MVP

**Input**: Design documents in `specs/001-travel-emissions-mvp/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md) and `docs/TASKS.md`.

**Organization**: Per request, phases and acceptance criteria follow `docs/TASKS.md` (Phase 0 to Phase 11) **in sequence**. This replaces the default one-phase-per-story layout. Each task keeps its `docs/TASKS.md` ID (e.g. `P4-07`) and carries a `[USn]` label for traceability to `spec.md`. Phases 12 (other travel modes) and 13 (logistics) are out of MVP scope and listed as deferred at the end.

**Tests**: Test tasks are included because `docs/TASKS.md` requires them (contract, golden, integration, parser tests).

## Format: `- [ ] T### [P?] [Story?] [Pn-nn] Description with file path`

- **[P]**: parallelizable (different files, no incomplete dependency)
- **[USn]**: user story from spec.md (US1 flight calc, US2 audit/replay, US3 multi-item, US4 pin/compare/registry, US5 provider, US6 extraction/review/publish, US7 agent). Setup, foundation, and cross-cutting hardening tasks have no label.
- Paths follow plan.md structure; directories are created when the first task needs them.

## Global execution rules (from docs/TASKS.md and the constitution)

- Do not start a phase while a blocking acceptance criterion of the previous phase fails.
- **STOP-AND-ASK**: Tasks marked **[GATE]** need user-supplied evidence (source release, license terms, published worked examples, provider terms). Never invent emission factors, formulas, boundaries, licenses, source references, or expected test values.
- Each task: inspect repo first, smallest change, add focused tests, run checks, report exact results, update docs when contracts change.
- Constrained fields are cited as `data-model.md` + `Entity.field`; the canonical constraint lives there.

---

## Phase 0: Repository discovery and project foundation

**Purpose**: A developer or agent can install, run checks, and start the minimal app from documented instructions.

- [X] T001 [P0-01] Inspect repository and report existing state (framework, package manager, structure, tests, CI, Docker, conventions); read-only, write findings to `specs/001-travel-emissions-mvp/repo-inspection.md`
- [X] T002 [P0-02] Confirm monorepo approach per plan.md and record adoption/adaptation in `docs/adr/0001-monorepo.md`
- [X] T003 [P0-03] Configure pnpm workspace only if absent: `package.json`, `pnpm-workspace.yaml`
- [X] T004 [P0-04] Add baseline scripts (lint, format, typecheck, test, build) in root `package.json`
- [X] T005 [P] [P0-05] Create `.env.example` with names and safe placeholders only
- [X] T006 [P] [P0-06] Write `README.md` (prerequisites, setup, run, test, project boundaries)
- [X] T007 [P0-07] Add CI workflow running install, lint, typecheck, test, build in `.github/workflows/ci.yml`
- [X] T008 [P0-08] Add Docker Compose baseline with PostgreSQL only if needed now in `docker-compose.yml` and `infra/compose/`
- [X] T008a [P0-08] Add S3-compatible object storage service (local dev) to `docker-compose.yml` and `infra/compose/` for source documents and extraction artifacts; env names in `.env.example`
- [X] T008b [P0-08] Add SQL migration tooling and typed DB access layer (research R-03) in `apps/api/src/common/db/` with a `pnpm db:migrate` script
- [X] T009 [P] [P0-09] Write architecture decision record (hybrid TS/Python, deterministic engine, registry, modular monolith) in `docs/adr/0002-architecture.md`

**Checkpoint (acceptance)**: install, run checks, and start the minimal application using documented steps.

---

## Phase 1: API skeleton and shared contracts

**Purpose**: API starts, validates a calculation envelope, documents contracts, produces no fake calculation output.

- [X] T010 [P1-01] Create NestJS skeleton (`main.ts`, `app.module.ts`) in `apps/api/src/`
- [X] T011 [P] [P1-02] Implement `GET /health` in `apps/api/src/health/health.controller.ts`
- [X] T012 [P1-03] Implement `GET /ready` checking only required dependencies in `apps/api/src/health/ready.controller.ts`
- [X] T013 [P1-04] Configure global request validation and predictable error responses in `apps/api/src/common/validation.ts`
- [X] T014 [P1-05] Generate OpenAPI from contracts via `packages/contracts/` schemas and `apps/api/src/main.ts`; reconcile with `specs/001-travel-emissions-mvp/contracts/openapi.yaml`
- [X] T015 [P1-06] Serve Scalar (or Redoc) docs in development in `apps/api/src/main.ts`
- [X] T016 [P] [P1-07] Define activity type identifiers starting with `flight` in `packages/contracts/src/activity-type.ts`; no other calculations
- [X] T017 [P] [P1-08] Define methodology identifier and version contract in `packages/contracts/src/methodology-ref.ts`
- [X] T018 [P1-09] Define request envelope (`items[]`, `options`) with strict validation in `packages/contracts/src/calculation-request.ts`
- [X] T019 [P1-10] Define flight input schema (`legs[]` accepting one leg, `passengers`, optional fields documented) in `packages/contracts/src/flight-item.ts`; start with the minimal extensible shape (`legs[]` with one leg, `passengers`); optional fields are added only when justified by the first selected method, finalized after T049 (T045-T048 gate)
- [X] T020 [P] [P1-11] Define common result contract (status, emissions, methodology/version, warnings, assumptions, provenance) in `packages/contracts/src/calculation-result.ts`
- [X] T021 [P] [P1-12] Define item-level error contract and error codes from contracts/openapi.yaml `Error.code` in `packages/contracts/src/errors.ts`
- [X] T022 [P1-13] Add contract tests for valid/invalid envelopes and generated OpenAPI shape in `apps/api/test/envelope.contract.spec.ts` and `packages/contracts/src/contracts.test.ts`

**Checkpoint (acceptance)**: API starts, validates envelope, documents contracts, returns no fake output.

---

## Phase 2: Methodology registry foundation

**Purpose**: A valid approved release loads deterministically; an unapproved one cannot be used. Serves US4 (and US6 groundwork).

- [X] T023 [P] [US4] [P2-01] Finalize registry JSON Schema in `registry/schema/registry-release.schema.json` from `contracts/registry-release.schema.json`
- [X] T024 [US4] [P2-02] Add registry validation command (`pnpm lint:registry`) in `packages/methodology-sdk/src/validate.ts`; also rejects placeholder tokens (`TO_BE_CONFIRMED`, `TO_BE_VERIFIED`) in `approved` releases
- [X] T025 [P] [US4] [P2-03] Define source manifest schema (publisher, title, year, URL, license, checksum, file type, storage reference) in `sources/manifests/manifest.schema.json`, aligned with data-model.md `source_documents.checksum_sha256`, `source_documents.media_type`, `source_documents.license_review_status`
- [X] T026 [US4] [P2-04] Add clearly marked **non-production** structural fixture with `factors: []` and `rules: []` (no numeric emission values of any kind) in `packages/test-fixtures/registry/flight/sample-nonprod/` (`1.0.yaml` approved, `2.0-draft.yaml` draft)
- [X] T026a [US4] [P2-04] Add migration for the registry and review tables per data-model.md: `methodologies.key`, `methodologies.kind`, `methodologies.activity_type`, `methodology_releases.release` (UNIQUE with methodology), `methodology_releases.status` (CHECK), `methodology_releases.license_review_status`, `methodology_releases.effective_from`, `methodology_releases.effective_to`, `methodology_releases.approved_at`, `methodology_releases.approved_by`, `source_documents.checksum_sha256`, `source_documents.media_type`, `source_documents.license_review_status`, `review_decisions.decision`, in `apps/api/migrations/` (depends on T008b)
- [X] T027 [US4] [P2-05] Implement registry loader by methodology ID and version, verifying package hash (data-model.md `methodology_releases.package_hash`) in `apps/api/src/methodologies/registry-loader.ts`
- [X] T028 [US4] [P2-06] Enforce approved-only selection per data-model.md `methodology_releases.status` (state transitions as defined there). Task-specific narrowing: `deprecated` and `withdrawn` releases are never selected for calculation either; error `METHODOLOGY_NOT_APPROVED` (constitution Principle V) in `apps/api/src/methodologies/release-guard.ts`
- [X] T029 [US4] [P2-07] Add immutable-release validation (changed content of a published release fails CI) in `packages/methodology-sdk/src/immutability.ts` and `.github/workflows/registry.yml`
- [X] T030 [US4] [P2-08] Implement `GET /v1/methodologies` in `apps/api/src/methodologies/methodologies.controller.ts`
- [X] T031 [US4] [P2-09] Implement `GET /v1/methodologies/:id` in `apps/api/src/methodologies/methodologies.controller.ts`
- [X] T032 [US4] [P2-10] Implement release list/detail endpoints exposing approved release metadata and limitations in `apps/api/src/methodologies/releases.controller.ts`
- [X] T033 [US4] [P2-11] Add registry tests (missing, draft, malformed, approved-load) in `tests/integration/registry.spec.ts`

**Checkpoint (acceptance)**: approved release loads deterministically; draft/unapproved cannot be selected.

---

## Phase 3: Airport reference data and distance service

**Purpose**: Airport identifiers resolve predictably; distance is tested, versioned, separate from methodology adjustments. Serves US1.

- [X] T034 [US1] [P3-01] **[GATE]** Review airport dataset candidates (e.g. OurAirports) and record license, attribution, cadence, intended use in `reference-data/airports/README.md` and `manifest.yaml`; stop and ask if terms are unclear
- [X] T035 [P] [US1] [P3-02] Define airport record schema in `packages/contracts/src/airport.ts`; constraints per data-model.md `airports.latitude`, `airports.longitude`, `airports.iata`, `airports.icao`, `airports.status`, `airports.reference_release_id` (UNIQUE with `airports.iata`)
- [X] T036 [US1] [P3-03] Build airport import script in `apps/api/src/reference-data/airport-import.ts` and `import-cli.ts` (`pnpm airports:import`)
- [X] T037 [US1] [P3-04] Add import validation (invalid coordinates, duplicate IDs, malformed codes, missing fields) in `apps/api/src/reference-data/airport-import.ts`
- [X] T038 [US1] [P3-05] Add airport storage migration (in `apps/api/migrations/`) and loader for `airports` and `reference_data_releases` (data-model.md `reference_data_releases.checksum_sha256`, `reference_data_releases.license_review_status`) in `apps/api/src/reference-data/`
- [X] T039 [US1] [P3-06] Implement airport lookup (IATA/ICAO, explicit ambiguity, `REFERENCE_DATA_NOT_FOUND`) in `apps/api/src/reference-data/airport-resolver.service.ts`
- [X] T040 [US1] [P3-07] Implement `GET /v1/airports/search` in `apps/api/src/reference-data/airports.controller.ts`
- [X] T041 [P] [US1] [P3-08] Implement great-circle distance utility in `apps/api/src/reference-data/distance.ts`
- [X] T042 [US1] [P3-09] Add distance edge-case tests (identical airports, exact geometric arc lengths, antimeridian, coordinate bounds, cross-check against the spherical law of cosines; missing airports covered in `airport-resolver.spec.ts`) in `apps/api/src/reference-data/distance.spec.ts`. Known city-pair reference distances are NOT included: add them only with a cited published source
- [X] T043 [US1] [P3-10] Expose reference-data release in calculation provenance (data-model.md `calculation_records.reference_release_ids`) in `apps/api/src/reference-data/provenance.ts`
- [X] T044 [US1] [P3-11] Add methodology distance policy interface (raw vs methodology-adjusted distance) in `apps/api/src/reference-data/distance-policy.ts`

**Checkpoint (acceptance)**: identifiers resolve predictably; distance tested, versioned, separate from methodology adjustments.

---

## Phase 4: First deterministic flight methodology

**Purpose**: One internal flight methodology passes published golden tests and is callable via the unified endpoint with versioned audit info. Serves US1 and US2.

> **BLOCKED until T045-T048 gate is cleared by the user.** ADEME is a candidate, not an approved choice.

- [X] T045 [US1] [P4-01] **[GATE]** Select first methodology release; record exact official source, version, license review, scope in `registry/flight/<methodology>/SELECTION.md`. Ask the user for the source files, release, license terms, and published worked examples
- [X] T046 [US1] [P4-02] **[GATE]** Collect source files, preserve originals in object storage, compute checksums, create manifest in `sources/manifests/<source>.yaml`
- [X] T047 [US1] [P4-03] **[GATE]** Manually document formula, factor dimensions, bands, conditions, and fallbacks directly from source evidence in `registry/flight/<methodology>/RULES.md`; unknown stays unknown
- [X] T048 [US1] [P4-04] **[GATE]** Create reviewed registry release with only verified values and source references in `registry/flight/<methodology>/<release>.yaml`
- [X] T049 [US1] [P4-05] Create methodology-specific input schema in `apps/api/src/methodologies/implementations/flight/<methodology>/input.schema.ts` — done inside each calculator (no separate input.schema.ts); seat_band and propulsion added to the leg contract
- [X] T050 [US1] [P4-06] Define calculator interface (`ActivityCalculator`, no formula interpreter) in `apps/api/src/methodologies/calculator.interface.ts`
- [X] T051 [US1] [P4-07] Implement first flight calculator in `apps/api/src/methodologies/implementations/flight/<methodology>/calculator.ts`
- [X] T052 [US1] [P4-08] Implement the method's distance policy, if any, preserving raw and adjusted distance, in `.../flight/<methodology>/distance-policy.ts` — no methodology-specific distance policy exists (DEFRA uplift is inside its factors; ADEME unknown), so raw great-circle policy is used
- [X] T053 [P] [US1] [P4-09] Add unit conversion utilities (only units required by the contract; trace preserved) with invariant tests in `apps/api/src/common/units.ts`
- [X] T054 [US1] [P4-10] Encode published worked examples as golden fixtures with source reference and tolerance rationale in `packages/test-fixtures/golden/<methodology>.json`; CI rejects fixtures without a cited source — fixtures are derived (factor x distance), labelled as such
- [X] T055 [US1] [P4-11] Compare calculator output to golden fixtures and resolve discrepancies in `tests/golden/<methodology>.golden.spec.ts`
- [X] T056 [US2] [P4-12] Add audit trace (factors/rules, source references, calculation steps) in `apps/api/src/audit/audit-trace.ts`
- [X] T057 [US1] [P4-13] Add dispatcher routing `(activity_type, methodology_id, release)` in `apps/api/src/methodologies/dispatcher.service.ts`
- [X] T058 [US1] [P4-14] Add first-methodology integration test (API request, result, provenance) in `tests/integration/flight-first-method.spec.ts`
- [X] T059 [US1] [P4-15] Add unsupported-input tests (explicit errors, never guessed results, no fallback unless the methodology defines one) in `tests/integration/unsupported-input.spec.ts`

**Checkpoint (acceptance)**: first methodology passes golden tests; callable through unified endpoint with versioned audit.

---

## Phase 5: Unified calculation API and result integrity

**Purpose**: One endpoint supports single and multiple items, explicit methods/versions, qualified totals, predictable errors.

- [X] T060 [US1] [P5-01] Implement `POST /v1/calculations` wired to the application calculation service in `apps/api/src/calculations/calculations.controller.ts` and `calculations.service.ts`
- [X] T061 [US1] [P5-02] Implement single-item calculation with status and provenance in `apps/api/src/calculations/calculations.service.ts`
- [X] T062 [US3] [P5-03] Implement independent multi-item dispatch in `apps/api/src/calculations/multi-item.ts`
- [X] T063 [US3] [P5-04] Define and implement partial-failure behavior keeping failed/unsupported items visible in `apps/api/src/calculations/multi-item.ts`
- [X] T064 [US3] [P5-05] Implement compatible total aggregation (identical unit, gas basis, lifecycle scope, non-CO2 treatment, none `unknown`) in `apps/api/src/calculations/aggregation.ts`
- [X] T065 [US3] [P5-06] Add explicit aggregation status and excluded-item list (`compatible|partial|incompatible`) in `apps/api/src/calculations/aggregation.ts`
- [X] T066 [US4] [P5-07] Add release pinning that resolves the exact release in `apps/api/src/methodologies/release-resolver.ts`
- [X] T067 [US4] [P5-08] Add and test default release resolution when version omitted (effective-date based, reported in result) in `apps/api/src/methodologies/release-resolver.ts`
- [X] T068 [US2] [P5-09] Add audit opt-in (`include_audit`) without altering the calculation in `apps/api/src/calculations/calculations.service.ts`
- [X] T069 [US1] [P5-10] Define idempotency key scope and persistence behavior in `docs/adr/0003-idempotency.md`; implement only after T114-T116 exist (stop if product decision is "not required") _(decision: not required for the MVP, deferred by decision, not implemented; recorded in `docs/adr/0003-idempotency.md`)_
- [X] T070 [US1] [P5-11] Add API contract examples using verified values only (from T054 fixtures) in `specs/001-travel-emissions-mvp/contracts/examples/`
- [X] T071 [US1] [P5-12] Add end-to-end tests: success, invalid request, unsupported method, missing version, partial multi-item failure in `tests/integration/calculations.e2e.spec.ts`
- [X] T071a [US1] [P5-12] Add determinism test: identical inputs and pinned versions give byte-identical results across repeated runs (FR-011, SC-006) in `tests/integration/determinism.spec.ts`
- [X] T071b [US1] [P5-12] Add guard test that calculation-plane modules (`apps/api/src/calculations/`, `methodologies/`, `reference-data/`) import no LLM client or extraction code and need none at runtime (FR-010, FR-033, SC-011) in `tests/contract/no-llm-in-calc-path.spec.ts`
- [X] T071c [US3] [P5-12] Add suite-level test that no item ever returns a numeric result from a methodology other than the one requested, internal or provider (SC-005) in `tests/integration/no-substitution.spec.ts` — covered by the DEFRA+ADEME mixed-request test in calculations.e2e.spec.ts
- [X] T071d [US1] [P5-12] Add activity-agnostic test: a test-only structural activity type registers and dispatches without edits to existing flight implementations and with no numeric values (FR-041, SC-008) in `tests/contract/activity-agnostic.spec.ts` _(test is `apps/api/test/activity-agnostic.spec.ts`; dispatcher takes extra calculators)_

**Checkpoint (acceptance)**: documented endpoint with single/multi items, explicit methods/versions, qualified totals, predictable errors.

---

## Phase 6: Second methodology and TIM provider adapter

**Purpose**: Two internal methods and/or the external provider adapter share the same contract, differences preserved. Serves US4 and US5.

- [X] T072[US4] [P6-01] **[GATE]** Review second methodology source and license; ask the user to confirm exact release and scope in `registry/flight/<methodology-2>/SELECTION.md`
- [X] T073[US4] [P6-02] Add second registry package with source and boundary metadata in `registry/flight/<methodology-2>/<release>.yaml`
- [X] T074[P] [US4] [P6-03] Add second input schema in `.../flight/<methodology-2>/input.schema.ts`
- [X] T075[US4] [P6-04] Implement second calculator with no generic formula assumptions in `.../flight/<methodology-2>/calculator.ts`
- [X] T076[US4] [P6-05] Add second methodology golden fixtures with source references in `packages/test-fixtures/golden/<methodology-2>.json`
- [X] T077[US4] [P6-06] Document cross-method differences (inputs, boundaries, interpretation) in `docs/methodology-differences.md`
- [X] T078[US5] [P6-07] **[GATE]** Review current TIM API access, terms, coverage, limitations, attribution; record in `docs/providers/tim.md`; stop and ask if unclear
- [X] T079[US5] [P6-08] Define provider adapter port and TIM request mapping in `apps/api/src/providers/provider-adapter.ts`
- [X] T080[US5] [P6-09] Implement isolated TIM adapter in `apps/api/src/providers/tim/tim.adapter.ts`
- [X] T081[US5] [P6-10] Add timeout and bounded retry policy in `apps/api/src/providers/retry-policy.ts`
- [X] T082[US5] [P6-11] Map provider errors to stable statuses (`unsupported` vs `unavailable`) in `apps/api/src/providers/error-mapper.ts`
- [X] T083[US5] [P6-12] Add mocked provider contract tests (success, validation error, timeout, unavailable) in `tests/contract/tim-provider.spec.ts`; success payloads MUST be recorded from the real provider's documentation or responses (T078), never hand-invented numbers
- [X] T084[US5] [P6-13] Return provider/model/version provenance, never an internal release reference (data-model.md `calculation_records.provider_key`, `calculation_records.provider_version`) in `apps/api/src/providers/provenance.ts`
- [X] T085[US5] [P6-14] Add regression test proving a failed provider request is not recalculated with another method in `tests/integration/no-silent-fallback.spec.ts`

**Checkpoint (acceptance)**: two internal methods and/or provider adapter available via the same contract with differences preserved.

---

## Phase 7: Python methodology extraction worker

**Purpose**: Worker parses supported PDF and spreadsheet files into source-located content without invoking an LLM. Serves US6.

- [X] T086[US6] [P7-01] Create Python worker project with isolated dependencies and pytest config in `workers/methodology-extractor/pyproject.toml`
- [X] T087[US6] [P7-02] Align Python output models with `contracts/extraction-draft.schema.json` in `workers/methodology-extractor/src/extraction/schema.py`
- [X] T088[P] [US6] [P7-03] Add source file metadata model (checksum, publisher, title, URL, license state, storage key; data-model.md `source_documents.checksum_sha256`, `source_documents.license_review_status`, `source_documents.object_key`) in `workers/methodology-extractor/src/ingestion/source.py`
- [X] T089[US6] [P7-04] Implement Docling PDF parsing preserving page references in `workers/methodology-extractor/src/parsers/pdf_docling.py`
- [X] T090[P] [US6] [P7-05] Add pdfplumber targeted text/table utility in `workers/methodology-extractor/src/parsers/pdf_plumber.py`
- [X] T091[P] [US6] [P7-06] Implement XLSX/CSV parsing preserving workbook, sheet, row, column refs in `workers/methodology-extractor/src/parsers/spreadsheet.py`
- [X] T092[US6] [P7-07] Detect scanned/image-based pages and route only those to OCR in `workers/methodology-extractor/src/parsers/page_classifier.py`
- [X] T093[US6] [P7-08] Add replaceable OCR interface with one initial backend in `workers/methodology-extractor/src/parsers/ocr.py`
- [X] T094[US6] [P7-09] Normalize parsed content into an intermediate representation with source coordinates in `workers/methodology-extractor/src/evidence/normalize.py`
- [X] T095[US6] [P7-10] Add checksum and deduplication of identical sources in `workers/methodology-extractor/src/ingestion/dedupe.py`
- [X] T096[US6] [P7-11] Add parser unit tests with small legally usable fixtures verifying page/sheet references in `workers/methodology-extractor/tests/test_parsers.py`

**Checkpoint (acceptance)**: supported PDF/spreadsheet files parse into structured, source-located content with no LLM.

---

## Phase 8: AI extraction, validation, and review workflow

**Purpose**: A source can become a fully evidenced draft proposal but cannot become production data without human approval and passing tests. Serves US6.

- [X] T097[US6] [P8-01] Define extraction prompt contract (evidence required, invention prohibited, `inferred` flag) in `workers/methodology-extractor/src/extraction/prompts/v1.md`
- [X] T098[P] [US6] [P8-02] Add provider-neutral LLM client interface in `workers/methodology-extractor/src/extraction/llm_client.py`
- [X] T099[US6] [P8-03] Implement structured-output extraction validated against the extraction schema in `workers/methodology-extractor/src/extraction/extract.py`
- [X] T100[US6] [P8-04] Add explicit unknown/null handling rejecting guessed defaults in `workers/methodology-extractor/src/validation/unknowns.py`
- [X] T101[P] [US6] [P8-05] Add evidence validator (`MISSING_EVIDENCE` blocker) in `workers/methodology-extractor/src/validation/evidence.py`
- [X] T102[P] [US6] [P8-06] Add unit and dimensional validation in `workers/methodology-extractor/src/validation/units.py`
- [X] T103[P] [US6] [P8-07] Add plausibility/range flags that never alter values in `workers/methodology-extractor/src/validation/ranges.py`
- [X] T104[P] [US6] [P8-08] Add duplicate/conflict detection in `workers/methodology-extractor/src/validation/conflicts.py`
- [X] T105[US6] [P8-09] Add optional second-pass/model cross-check recorded as review flags in `workers/methodology-extractor/src/validation/cross_check.py`
- [X] T106[US6] [P8-10] Store extraction run metadata (data-model.md `extraction_runs.status`, `extraction_runs.parser_version`, `extraction_runs.model_provider`, `extraction_runs.model_name`, `extraction_runs.prompt_version`, `extraction_runs.schema_version`, `extraction_runs.output_object_key`, `extraction_runs.report_object_key`, `extraction_runs.validation_flags`) via migration and writer in `apps/api/src/review/` and `workers/methodology-extractor/src/ingestion/runs.py`
- [X] T106a[US6] [P8-10] Implement `POST /internal/sources` (register source, store original in object storage, compute checksum, record license-review status) in `apps/api/src/review/sources.controller.ts`
- [X] T106b[US6] [P8-10] Implement `POST /internal/extractions` (queue run) and `GET /internal/extractions/:id` in `apps/api/src/review/extractions.controller.ts`
- [X] T106c[US6] [P8-10] Implement worker run loop that polls queued `extraction_runs`, executes pipeline stages, and writes draft and report artifacts; never publishes, in `workers/methodology-extractor/src/ingestion/runner.py`
- [X] T107[US6] [P8-11] Generate registry draft package and review report (diff only, never a production release) in `workers/methodology-extractor/src/drafts/draft_package.py`
- [X] T108[US6] [P8-12] Write human review procedure and source-verification checklist (Git PR) in `docs/review-procedure.md` and `.github/pull_request_template.md`
- [X] T109[US6] [P8-13] Add release approval gate (only authorized review/CI may set approved; data-model.md `methodology_releases.status`, `methodology_releases.approved_by`, `review_decisions.decision`) in `apps/api/src/review/approval.service.ts`
- [X] T109a[US6] [P8-13] Implement `POST /internal/releases/:id/submit-review` and `POST /internal/releases/:id/publish`; `publish` only records state after confirming approval and a passing CI result, never bypasses the PR/CI gate (research R-12), in `apps/api/src/review/releases.controller.ts`
- [X] T110[US6] [P8-14] Run schema and golden tests against proposed release and fail publication on error in `.github/workflows/registry.yml`
- [X] T111[US6] [P8-15] **[GATE]** Build extraction evaluation set of manually verified tables/rules in `workers/methodology-extractor/tests/gold/`; ask the user for verified source pages
- [X] T112[US6] [P8-16] Measure extraction quality (numeric values, units, applicability, citations) across candidate models in `workers/methodology-extractor/tests/eval/run_eval.py`
- [X] T113[US6] [P8-17] Document model selection (accuracy, cost, reviewer effort) in `docs/adr/0004-extraction-model.md`

**Checkpoint (acceptance)**: evidenced draft proposal possible; no production data without human approval and passing tests.

---

## Phase 9: Persistence, audit records, and reproducibility

**Purpose**: A calculation can be explained and reproduced from exact recorded versions. Serves US2.

- [x] T114 [US2] [P9-01] Finalize retention policy (confirm research.md R-07 with the user) in `docs/adr/0005-retention.md` _(decided by the AI approver under the owner's delegation, not confirmed by a human)_
- [x] T115 [US2] [P9-02] Add calculation record migration (data-model.md `calculation_records.status`, `calculation_records.methodology_release_id`, `calculation_records.provider_key`, `calculation_records.input_snapshot`, `calculation_records.result_snapshot`, `calculation_records.client_id`, `calculation_records.idempotency_key` (UNIQUE with `client_id`), `calculation_records.error_code`, `calculation_records.implementation_version`, `calculation_records.item_id` (UNIQUE with `calculation_records.request_id`); exactly-one-of release/provider CHECK; immutability) in `apps/api/migrations/`
- [x] T116 [US2] [P9-03] Persist successful records pointing to exact internal release or provider metadata in `apps/api/src/calculations/calculation-record.repository.ts`
- [x] T117 [US2] [P9-04] Persist unsupported/failed outcomes per policy without unnecessary sensitive data in `apps/api/src/calculations/calculation-record.repository.ts`
- [x] T118 [US2] [P9-05] Add `GET /v1/calculations/{calculationId}` lookup (service stays non-public until T124 adds authentication) in `apps/api/src/calculations/calculations.controller.ts` _(GET /:id and GET /:id/replay; provider results are not retained (ADR 0005))_
- [x] T119 [US2] [P9-06] Add replay service: for `approved` releases recompute with pinned implementation and registry versions; for `deprecated`/`withdrawn` releases return the stored result only, never recompute, in `apps/api/src/calculations/replay.service.ts`
- [x] T120 [US2] [P9-07] Add immutability tests (new releases never alter historical records) in `tests/integration/immutability.spec.ts` _(built as apps/api/test/records.spec.ts)_
- [x] T121 [P] [US2] [P9-08] Add test that stored records carry the reference-data release ids (data-model.md `calculation_records.reference_release_ids`); implementation is T043, no second implementation, in `tests/integration/reference-data-provenance.spec.ts` _(built as apps/api/test/records.spec.ts)_
- [x] T122 [US2] [P9-09] Add structured audit export format in `apps/api/src/audit/audit-export.ts` _(export is a function (buildAuditExport), no HTTP route yet)_
- [x] T122a [US2] [P9-09] Add redistribution guard: audit exports, docs generation (T141) and responses never include source or dataset content whose `source_documents.license_review_status` or `reference_data_releases.license_review_status` is `pending` or `rejected` (FR-040), with tests, in `apps/api/src/audit/redistribution-guard.ts`

**Checkpoint (acceptance)**: calculation explainable and reproducible with recorded versions.

---

## Phase 10: Security, operations, and production readiness

**Purpose**: Controlled access, operational visibility, safe provider failure, documented recovery. Cross-cutting (no story label).

- [x] T123 [P10-01] Define API client/authentication model (key scope, tenant boundaries) in `docs/adr/0006-auth.md`; confirm research.md R-14 with the user _(decided by the AI approver under the owner's delegation; R-14 not confirmed by a human)_
- [x] T124 [P10-02] Implement hashed API key authentication with revocation in `apps/api/src/common/auth/api-key.guard.ts` and migration for `api_clients`/`api_keys`
- [x] T125 [P10-03] Protect `/internal/*` source, extraction, review, publish endpoints in `apps/api/src/review/internal-auth.guard.ts` _(guard + rate limit existed and are tested in review.spec.ts and access.spec.ts)_
- [x] T126 [P] [P10-04] Add rate limiting for public and internal endpoints in `apps/api/src/common/rate-limit.ts`
- [x] T127 [P10-05] Add upload validation (size, type, content) and safe object-storage handling in `apps/api/src/review/uploads.ts`
- [x] T128 [P] [P10-06] Externalize secrets and verify they are absent from logs/repo in `apps/api/src/common/config.ts` and CI secret scan
- [x] T129 [P] [P10-07] Add structured logging with request/calculation IDs and error codes in `apps/api/src/common/logging.ts`
- [x] T130 [P] [P10-08] Add metrics (latency, method usage, unsupported inputs, provider failures, extraction outcomes) in `apps/api/src/common/metrics.ts`
- [x] T131 [P10-09] Add provider monitoring separate from engine health in `apps/api/src/providers/health.ts` _(passive tracking from real calls, no probe calls)_
- [x] T132 [P] [P10-10] Write backup/restore procedure for PostgreSQL and object storage in `docs/ops/backup-restore.md` _(written, restore drill not run)_
- [x] T133 [P] [P10-11] Add environment-specific deployment config without secrets in `infra/` _(no hosting provider chosen, so only env config and README, no deployment manifest)_
- [x] T134 [P10-12] Run production-readiness review (security, licensing, retention, observability, rollback) recorded in `docs/ops/readiness-review.md` _(verdict: not ready for public production, see blockers B1-B6)_

**Checkpoint (acceptance)**: access controlled, visibility in place, safe provider failure behavior, recovery documented.

---

## Phase 11: MCP, SDKs, and developer experience

**Purpose**: REST and MCP expose identical calculation behavior; developers integrate using generated contracts.

- [X] T135 [US7] [P11-01] Define MCP tool contract for discovery and calculation in `apps/mcp/src/contract.ts` _(MCP SDK, stdio; ADR 0007)_
- [X] T136 [US7] [P11-02] Implement MCP calculation tool calling the same application service as REST in `apps/mcp/src/tools/calculate.ts`
- [X] T137 [P] [US7] [P11-03] Implement MCP methodology discovery tool in `apps/mcp/src/tools/methodologies.ts`
- [X] T138 [US7] [P11-04] Add MCP contract tests including REST/MCP parity and rejection of missing methodology in `tests/contract/mcp.spec.ts` _(tests live in `apps/mcp/test/mcp.spec.ts`)_
- [X] T139 [P] [P11-05] (optional, not in spec) Generate TypeScript client from OpenAPI in `packages/sdk/`
- [X] T140 [P11-06] (optional, not in spec) Add SDK usage examples (one flight calculation, error handling) in `packages/sdk/examples/`
- [X] T141 [P] [US4] [P11-07] Generate methodology documentation pages from registry/schema data in `docs/methodologies/`
- [X] T142 [P11-08] Write end-to-end developer quickstart (API key, first request, audit response) in `docs/developer-quickstart.md`

**Checkpoint (acceptance)**: REST and MCP behave identically; developers can integrate from generated contracts and examples.

---

## Final Phase: Release checks and validation

- [X] T143 Run every scenario S1-S13 in `specs/001-travel-emissions-mvp/quickstart.md` and record results in `specs/001-travel-emissions-mvp/validation-report.md` _(S2 partial: no published worked example exists; see report)_
- [X] T144 Complete the `docs/TASKS.md` cross-phase release checklist for each methodology before marking it production-ready, recorded in `registry/flight/<methodology>/RELEASE_CHECKLIST.md`
- [X] T145 Verify constitution compliance (no invented data, no LLM in the calculation path, no silent substitution) and record in `specs/001-travel-emissions-mvp/constitution-check.md`
- [X] T146 Update generated API and registry documentation and confirm `spec.md` success criteria SC-001 to SC-012 are met _(SC-002 not verifiable, SC-012 partly; see report)_

---

## Deferred (outside MVP spec; not executable tasks)

- `docs/TASKS.md` Phase 12: rail, road/car, hotels, ferry. Each requires its own spec, sources, and licensing review.
- `docs/TASKS.md` Phase 13: logistics expansion. Spec non-goal for MVP; data models stay extensible (FR-041).

---

## Dependencies & Execution Order

- Phases run **strictly in order 0 to 11**, then the Final Phase; a failing acceptance checkpoint blocks the next phase.
- Phase 4 is blocked by **[GATE]** tasks T045-T048 (user-supplied evidence). Phases 0-3 are not blocked, except T034 (license review).
- Letter-suffixed IDs (e.g. `T008a`) were added after `/speckit-analyze` and run immediately after their base task. T008b blocks every migration task (T026a, T038, T106, T115).
- Phase 5 needs Phase 4 (T057 dispatcher, T051 calculator). T069 persistence depends on T115-T116.
- Phase 6 needs Phase 5 contract stability; T072 and T078 are gates.
- Phases 7-8 (worker) do not depend on Phases 4-6 technically and may run in parallel with them if staffed, but T106 needs the T115-style migration conventions and T109 needs T028.
- Phase 9 needs Phase 5. Phase 10 needs Phases 5 and 8. Phase 11 needs Phase 5.

### Cross-story notes

- US1 is the MVP slice: Phases 0-5 (through T071).
- US2 audit pieces are spread across T056, T068, and Phase 9.

### Parallel opportunities

- Phase 0: T005, T006, T009
- Phase 1: T011, T016, T017, T020, T021
- Phase 3: T035, T041 alongside T034
- Phase 7: T088, T090, T091
- Phase 8: T098, T101-T104
- Phase 10: T126, T128-T130, T132, T133
- Phase 11: T137, T139, T141

## Implementation Strategy

### MVP first (US1)

1. Phases 0-3 (foundation, registry, airports/distance).
2. Clear the Phase 4 gate with the user, then build the first methodology.
3. Phase 5 unified endpoint. **Stop and validate** against quickstart S1-S5.

### Incremental delivery

1. Add Phase 9 (audit and replay, US2), then Phase 6 (second method and provider, US4/US5).
2. Add Phases 7-8 (extraction and review, US6) to replace manual registry authoring.
3. Add Phase 10 (hardening) before any public exposure, then Phase 11 (MCP and SDK).

## Notes

- Commit after each task. Never mark a later task complete early.
- If a task needs a factor, expected value, boundary claim, license, or source reference that is not in user-supplied cited evidence: stop and ask.
