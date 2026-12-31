# Implementation Tasks

## Travel Emissions Intelligence API

**Status:** Proposed execution checklist\
**Task sizing:** Each checkbox should be small enough for one focused
coding-agent session.\
**Execution rule:** Inspect the existing repository before changing it.
Do not overwrite working code or introduce broad refactors without
evidence.

------------------------------------------------------------------------

## How to execute this task list

For every task, the coding agent should:

1.  Inspect the current repository, conventions, dependencies, and
    tests.
2.  State the files it intends to change and the smallest implementation
    plan.
3.  Implement only the task's scope.
4.  Add or update tests.
5.  Run relevant checks and report exact results.
6.  Update documentation when contracts or behavior change.
7.  Avoid inventing methodology factors, formulas, licenses, or expected
    results.

Do not start a later phase while a blocking acceptance criterion in the
current phase is failing.

------------------------------------------------------------------------

# Phase 0 --- Repository discovery and project foundation

-   [ ] **P0-01 --- Inspect repository and report existing state.**
    Identify framework, package manager, directory structure, tests, CI,
    Docker setup, and existing conventions. Do not modify files.
-   [ ] **P0-02 --- Confirm monorepo approach.** Based on repository
    inspection, document whether the proposed monorepo can be adopted
    directly or needs a minimal adaptation.
-   [ ] **P0-03 --- Establish workspace tooling.** Configure the
    selected TypeScript package manager/workspace only if it is not
    already configured.
-   [ ] **P0-04 --- Add baseline project scripts.** Add consistent
    scripts for lint, format, typecheck, test, and build.
-   [ ] **P0-05 --- Add environment example.** Create/update
    `.env.example` with names and safe placeholders only; never add real
    credentials.
-   [ ] **P0-06 --- Add initial README.** Document prerequisites, setup,
    run, test, and project boundaries.
-   [ ] **P0-07 --- Add initial CI workflow.** Run install, lint,
    typecheck, tests, and build for the existing application.
-   [ ] **P0-08 --- Add local Docker Compose baseline.** Add only the
    dependencies required for the current phase, initially PostgreSQL if
    needed.
-   [ ] **P0-09 --- Create architecture decision record.** Record hybrid
    TypeScript/Python, deterministic engine, registry, and
    modular-monolith decisions.

**Phase acceptance:** A new developer or agent can install dependencies,
run checks, and start the minimal application using documented
instructions.

# Phase 1 --- API skeleton and shared contracts

-   [ ] **P1-01 --- Create NestJS application skeleton.** Add the API
    entry point and root module following repository conventions.
-   [ ] **P1-02 --- Add health endpoint.** Implement `GET /health` with
    a minimal liveness response.
-   [ ] **P1-03 --- Add readiness endpoint.** Implement `GET /ready` and
    check only dependencies that are actually required.
-   [ ] **P1-04 --- Configure request validation.** Add global DTO
    validation and predictable validation error responses.
-   [ ] **P1-05 --- Configure OpenAPI generation.** Generate an initial
    OpenAPI document from API contracts.
-   [ ] **P1-06 --- Add Scalar or Redoc.** Serve interactive API
    documentation in development.
-   [ ] **P1-07 --- Define activity type identifiers.** Add stable
    identifiers beginning with `flight`; do not implement unsupported
    activity calculations.
-   [ ] **P1-08 --- Define methodology identifier contract.** Add
    normalized methodology IDs and version representation.
-   [ ] **P1-09 --- Define common calculation request envelope.** Add
    `items[]` and shared options with strict validation.
-   [ ] **P1-10 --- Define flight input DTO.** Add only fields justified
    by the initial selected method requirements; document optional
    fields.
-   [ ] **P1-11 --- Define common calculation result contract.** Include
    status, emissions value/unit, methodology version, warnings,
    assumptions, and provenance.
-   [ ] **P1-12 --- Define item-level error contract.** Add stable error
    codes for unsupported inputs, missing methods, and provider
    failures.
-   [ ] **P1-13 --- Add contract tests.** Test valid and invalid request
    envelopes and generated OpenAPI shape.

**Phase acceptance:** The API starts, validates a calculation envelope,
documents its contracts, and has no fake calculation output.

# Phase 2 --- Methodology registry foundation

-   [ ] **P2-01 --- Define registry JSON Schema.** Specify required
    fields for methodology identity, activity, release, implementation,
    inputs, boundaries, sources, and license metadata.
-   [ ] **P2-02 --- Add registry schema validation command.** Validate
    registry files in CI or a local script.
-   [ ] **P2-03 --- Define source manifest schema.** Include publisher,
    title, year, URL, license, checksum, file type, and storage
    reference.
-   [ ] **P2-04 --- Add sample registry fixture.** Create a clearly
    marked non-production fixture with no real emission factors.
-   [ ] **P2-05 --- Implement registry loader.** Load a registry release
    by stable methodology ID and version.
-   [ ] **P2-06 --- Enforce approved status.** Ensure draft/unapproved
    releases cannot be selected for calculations.
-   [ ] **P2-07 --- Add immutable release validation.** Prevent
    accidental in-place changes to an already published release through
    the release process.
-   [ ] **P2-08 --- Add methodology listing endpoint.** Implement
    `GET /v1/methodologies`.
-   [ ] **P2-09 --- Add methodology detail endpoint.** Implement
    `GET /v1/methodologies/:id`.
-   [ ] **P2-10 --- Add release listing/detail endpoints.** Expose
    approved release metadata and documented limitations.
-   [ ] **P2-11 --- Add registry tests.** Cover missing releases, draft
    releases, malformed files, and successful approved release loading.

**Phase acceptance:** A valid approved registry release can be loaded
deterministically, and an unapproved release cannot be used.

# Phase 3 --- Airport reference data and distance service

-   [ ] **P3-01 --- Review airport dataset candidates and license.**
    Confirm source, attribution, update cadence, and intended usage
    before ingesting.
-   [ ] **P3-02 --- Define airport record schema.** Include identifiers,
    coordinates, name, country/region, status, and source release.
-   [ ] **P3-03 --- Build airport import script.** Parse the selected
    source into normalized records.
-   [ ] **P3-04 --- Add airport data validation.** Detect invalid
    coordinates, duplicate identifiers, malformed codes, and missing
    required fields.
-   [ ] **P3-05 --- Add airport storage.** Store the normalized dataset
    in the chosen initial storage layer.
-   [ ] **P3-06 --- Implement airport lookup service.** Resolve
    supported IATA/ICAO identifiers and handle ambiguity explicitly.
-   [ ] **P3-07 --- Add airport search endpoint.** Implement
    `GET /v1/airports/search`.
-   [ ] **P3-08 --- Implement great-circle distance utility.** Add a
    tested Haversine or equivalent calculation.
-   [ ] **P3-09 --- Add distance edge-case tests.** Cover identical
    airports, known city pairs, coordinate bounds, and missing airports.
-   [ ] **P3-10 --- Record airport dataset version.** Make the
    reference-data release visible to calculation provenance.
-   [ ] **P3-11 --- Add methodology distance policy interface.** Allow a
    methodology to specify its distance treatment without assuming
    great-circle distance is universally sufficient.

**Phase acceptance:** Airport identifiers resolve predictably and
distance results are tested, versioned, and separate from
methodology-specific adjustments.

# Phase 4 --- First deterministic flight methodology

> Choose the first methodology only after confirming the exact source
> release, license, input requirements, boundaries, and published
> examples. ADEME is a candidate from the research, not an automatically
> approved choice.

-   [ ] **P4-01 --- Select first flight methodology release.** Record
    the exact official source, publication/version, license review, and
    intended scope.
-   [ ] **P4-02 --- Collect source files and create manifest.** Preserve
    originals and compute checksums.
-   [ ] **P4-03 --- Manually identify required methodology rules.**
    Document formula, factor dimensions, bands, conditions, and
    fallbacks directly from source evidence.
-   [ ] **P4-04 --- Create reviewed registry release.** Add only
    verified values and source references.
-   [ ] **P4-05 --- Create methodology-specific input schema.** Validate
    the actual method's required and optional inputs.
-   [ ] **P4-06 --- Define methodology calculator interface.** Implement
    the shared interface without adding a generic formula interpreter.
-   [ ] **P4-07 --- Implement first flight calculator.** Implement the
    selected methodology's actual rules in reviewed code.
-   [ ] **P4-08 --- Add distance policy for the method.** Implement its
    specified distance calculation/adjustment, if any.
-   [ ] **P4-09 --- Add unit conversion utilities.** Support only the
    units required by the initial contract and test conversion
    invariants.
-   [ ] **P4-10 --- Encode published worked examples.** Add golden
    fixtures with source references and documented tolerances.
-   [ ] **P4-11 --- Compare calculator output to golden examples.**
    Resolve discrepancies before declaring the method ready.
-   [ ] **P4-12 --- Add audit trace.** Return the factors/rules, source
    references, and calculation steps used by the implementation.
-   [ ] **P4-13 --- Add methodology dispatcher.** Route
    `(activity_type, methodology_id, release)` to the correct
    implementation.
-   [ ] **P4-14 --- Add first methodology integration test.** Submit an
    API request and verify the result and provenance.
-   [ ] **P4-15 --- Add unsupported-input tests.** Ensure unsupported
    combinations return explicit errors and never guessed results.

**Phase acceptance:** One internal flight methodology passes its
published golden tests and is callable through the unified endpoint with
versioned audit information.

# Phase 5 --- Unified calculation API and result integrity

-   [ ] **P5-01 --- Implement `POST /v1/calculations`.** Connect request
    validation to the application calculation service.
-   [ ] **P5-02 --- Implement single-item calculation.** Return one item
    result with status and provenance.
-   [ ] **P5-03 --- Implement multi-item dispatch.** Calculate each item
    independently.
-   [ ] **P5-04 --- Define partial failure behavior.** Ensure
    unsupported/failed items remain visible in the response.
-   [ ] **P5-05 --- Implement compatible total aggregation.** Sum only
    results whose units and aggregation semantics are compatible.
-   [ ] **P5-06 --- Add explicit aggregation status.** Report when a
    total is omitted or qualified due to incompatible boundaries or
    failed items.
-   [ ] **P5-07 --- Add methodology version pinning.** Resolve exact
    releases when requested.
-   [ ] **P5-08 --- Add default release resolution.** Define and test
    how the current approved release is selected when the client omits a
    version.
-   [ ] **P5-09 --- Add audit opt-in behavior.** Return the agreed level
    of trace detail without changing the calculation itself.
-   [ ] **P5-10 --- Add idempotency support if required.** Define key
    scope and persistence behavior before implementing.
-   [ ] **P5-11 --- Add API contract examples.** Document realistic
    inputs and outputs using verified values only.
-   [ ] **P5-12 --- Add end-to-end calculation tests.** Cover success,
    invalid request, unsupported method, missing version, and partial
    multi-item failure.

**Phase acceptance:** One documented endpoint supports single and
multiple items, explicit methods/versions, qualified totals, and
predictable errors.

# Phase 6 --- Second methodology and TIM provider adapter

-   [ ] **P6-01 --- Review second methodology source and license.**
    Confirm exact release and supported scope.
-   [ ] **P6-02 --- Add second methodology registry package.** Include
    source and boundary metadata.
-   [ ] **P6-03 --- Add second methodology input schema.** Keep
    method-specific requirements explicit.
-   [ ] **P6-04 --- Implement second methodology calculator.** Add
    reviewed code and no generic formula assumptions.
-   [ ] **P6-05 --- Add second methodology golden fixtures.** Use
    published worked examples and source references.
-   [ ] **P6-06 --- Verify cross-method differences.** Document
    differences in inputs, boundaries, and output interpretation.
-   [ ] **P6-07 --- Review current TIM API and licensing.** Confirm
    current API access, terms, coverage, limitations, and attribution
    obligations.
-   [ ] **P6-08 --- Define TIM provider adapter contract.** Map
    supported internal flight inputs to the external API request.
-   [ ] **P6-09 --- Implement TIM adapter.** Keep provider-specific code
    isolated from internal methodology implementations.
-   [ ] **P6-10 --- Add provider timeout and bounded retry policy.**
    Avoid indefinite requests and uncontrolled retries.
-   [ ] **P6-11 --- Map provider errors to stable API statuses.**
    Preserve the distinction between unsupported input and provider
    outage.
-   [ ] **P6-12 --- Add mocked provider contract tests.** Test success,
    validation errors, timeout, and unavailable responses.
-   [ ] **P6-13 --- Add provider provenance.** Return
    provider/model/version metadata when available.
-   [ ] **P6-14 --- Prohibit silent fallback.** Add a regression test
    proving a failed TIM request is not silently recalculated with
    another method.

**Phase acceptance:** At least two internal methods and/or an external
TIM adapter are available through the same API contract, with their
differences preserved.

# Phase 7 --- Python methodology extraction worker

-   [ ] **P7-01 --- Create Python worker project.** Add isolated
    dependency management and test configuration.
-   [ ] **P7-02 --- Define shared extraction schema.** Align Python
    output with the registry draft schema.
-   [ ] **P7-03 --- Add source file metadata model.** Include checksum,
    publisher, title, source URL, license state, and storage key.
-   [ ] **P7-04 --- Implement PDF text parsing with Docling.** Preserve
    page-level references where available.
-   [ ] **P7-05 --- Add pdfplumber fallback/parser utility.** Use it for
    targeted text/table extraction where appropriate.
-   [ ] **P7-06 --- Implement XLSX/CSV parsing.** Preserve workbook,
    sheet, row, and column references.
-   [ ] **P7-07 --- Detect scanned/image-based pages.** Route only those
    pages to OCR/vision processing.
-   [ ] **P7-08 --- Add OCR adapter.** Implement a replaceable OCR
    interface and one selected initial backend.
-   [ ] **P7-09 --- Normalize parsed content.** Produce a structured
    intermediate representation with source coordinates.
-   [ ] **P7-10 --- Add source checksum and deduplication.** Avoid
    treating identical source files as new versions unnecessarily.
-   [ ] **P7-11 --- Add parser unit tests.** Use small legally usable
    fixtures and verify page/sheet references.

**Phase acceptance:** Worker can parse supported PDF and spreadsheet
files into structured, source-located content without invoking an LLM.

# Phase 8 --- AI extraction, validation, and review workflow

-   [ ] **P8-01 --- Define extraction prompt contract.** Require
    evidence for every factor/rule and prohibit invented values.
-   [ ] **P8-02 --- Add provider-neutral LLM client interface.** Keep
    model vendor-specific code behind an adapter.
-   [ ] **P8-03 --- Implement structured-output extraction.** Validate
    output against the extraction schema.
-   [ ] **P8-04 --- Add explicit unknown/null handling.** Reject guessed
    defaults for missing source information.
-   [ ] **P8-05 --- Add evidence validator.** Reject factors/rules
    without page/table/sheet/row references as appropriate.
-   [ ] **P8-06 --- Add unit and dimensional validation.** Check that
    factor values include interpretable units and bases.
-   [ ] **P8-07 --- Add plausibility/range flags.** Flag suspicious
    values for review; do not silently alter them.
-   [ ] **P8-08 --- Add duplicate/conflict detection.** Identify
    conflicting factors for the same apparent applicability.
-   [ ] **P8-09 --- Add optional second-pass/model cross-check.** Record
    disagreements as review flags.
-   [ ] **P8-10 --- Store extraction run metadata.** Record parser,
    model, prompt, schema, and source versions.
-   [ ] **P8-11 --- Generate registry draft package.** Output a proposed
    registry diff, never a production release.
-   [ ] **P8-12 --- Add human review procedure.** Start with Git pull
    requests and a checklist for source verification.
-   [ ] **P8-13 --- Add release approval gate.** Only authorized
    review/CI process can mark a release approved.
-   [ ] **P8-14 --- Run golden tests against proposed release.** Fail
    publication on test or schema errors.
-   [ ] **P8-15 --- Add extraction evaluation dataset.** Build a small
    manually verified set of representative tables and rules.
-   [ ] **P8-16 --- Measure extraction quality.** Compare exact numeric
    values, units, applicability, and citations across candidate models.
-   [ ] **P8-17 --- Document model selection.** Choose based on measured
    accuracy, cost, and reviewer effort.

**Phase acceptance:** A source document can become a fully evidenced
draft registry proposal, but cannot become production data without human
approval and passing tests.

# Phase 9 --- Persistence, audit records, and reproducibility

-   [ ] **P9-01 --- Finalize calculation retention policy.** Decide what
    is stored by default and how long it is retained.
-   [ ] **P9-02 --- Add calculation record schema/migration.** Store
    normalized inputs, results, status, and version references.
-   [ ] **P9-03 --- Persist successful calculation records.** Ensure
    records point to exact internal releases or external provider
    metadata.
-   [ ] **P9-04 --- Persist unsupported/failed outcomes where policy
    requires.** Preserve enough context for debugging without storing
    unnecessary sensitive data.
-   [ ] **P9-05 --- Add calculation lookup endpoint if needed.**
    Retrieve a prior record by ID with appropriate authorization.
-   [ ] **P9-06 --- Add replay service.** Re-run using pinned
    implementation and registry versions where supported.
-   [ ] **P9-07 --- Add immutability tests.** Ensure new registry
    releases do not alter historical calculation records.
-   [ ] **P9-08 --- Add reference-data version tracking.** Record
    airport dataset release and any other reference data used.
-   [ ] **P9-09 --- Add audit export format.** Provide a structured
    record suitable for downstream review.

**Phase acceptance:** A calculation can be explained and, where
dependencies remain available, reproduced using the exact recorded
versions.

# Phase 10 --- Security, operations, and production readiness

-   [ ] **P10-01 --- Define API client/authentication model.** Decide
    key scope, tenant boundaries, and access requirements.
-   [ ] **P10-02 --- Implement API key authentication.** Store only
    hashed keys and support revocation.
-   [ ] **P10-03 --- Add authorization to internal endpoints.** Protect
    source, extraction, review, and publish operations.
-   [ ] **P10-04 --- Add rate limiting.** Apply limits appropriate to
    public calculation and internal endpoints.
-   [ ] **P10-05 --- Add upload validation.** Enforce file size/type
    limits and safe object-storage handling.
-   [ ] **P10-06 --- Add secret management.** Ensure credentials are
    externalized and absent from logs and repository.
-   [ ] **P10-07 --- Add structured logging.** Include
    request/calculation IDs and stable error codes.
-   [ ] **P10-08 --- Add metrics.** Track calculation latency, method
    usage, unsupported inputs, provider failures, and extraction
    outcomes.
-   [ ] **P10-09 --- Add external provider monitoring.** Separate
    provider availability from internal engine health.
-   [ ] **P10-10 --- Add backup and restore procedure.** Cover
    PostgreSQL metadata and source object storage.
-   [ ] **P10-11 --- Add deployment configuration.** Provide
    environment-specific configuration without embedding secrets.
-   [ ] **P10-12 --- Run production-readiness review.** Verify security,
    licensing, data retention, observability, and rollback procedures.

**Phase acceptance:** The service has controlled access, operational
visibility, safe provider failure behavior, and documented recovery
procedures.

# Phase 11 --- MCP, SDKs, and developer experience

-   [ ] **P11-01 --- Define MCP tool contract.** Expose methodology
    discovery and calculation with typed inputs/outputs.
-   [ ] **P11-02 --- Implement MCP calculation tool.** Call the same
    application service as REST.
-   [ ] **P11-03 --- Implement MCP methodology discovery tool.** Return
    available approved methods and their requirements.
-   [ ] **P11-04 --- Add MCP contract tests.** Verify structured
    responses and error handling.
-   [ ] **P11-05 --- Generate TypeScript client or SDK.** Generate from
    OpenAPI where practical.
-   [ ] **P11-06 --- Add SDK usage examples.** Include one flight
    calculation and error handling.
-   [ ] **P11-07 --- Publish methodology documentation pages.** Generate
    supported inputs, release metadata, boundaries, examples, and
    sources from registry/schema data.
-   [ ] **P11-08 --- Add end-to-end developer quickstart.** Document API
    key setup, first request, and audit response.

**Phase acceptance:** REST and MCP expose the same calculation behavior,
and developers can integrate using generated contracts and examples.

# Phase 12 --- Expand travel activity coverage

Do not begin an activity until its methodology, source, licensing, and
validation plan are identified.

## Rail

-   [ ] **P12-R01 --- Research candidate rail methodologies and official
    datasets.**
-   [ ] **P12-R02 --- Define rail activity and input schema.**
-   [ ] **P12-R03 --- Add reviewed rail registry release.**
-   [ ] **P12-R04 --- Implement first rail methodology.**
-   [ ] **P12-R05 --- Add published-example/golden tests.**
-   [ ] **P12-R06 --- Add rail API integration tests and
    documentation.**

## Road / car

-   [ ] **P12-C01 --- Research candidate vehicle and road
    methodologies.**
-   [ ] **P12-C02 --- Define car activity schema and vehicle
    classification approach.**
-   [ ] **P12-C03 --- Add reviewed road registry release.**
-   [ ] **P12-C04 --- Implement first road/car methodology.**
-   [ ] **P12-C05 --- Add golden and edge-case tests.**
-   [ ] **P12-C06 --- Add road/car API documentation.**

## Hotels

-   [ ] **P12-H01 --- Review HCMI and other applicable hotel
    methodologies, sources, and terms.**
-   [ ] **P12-H02 --- Define hotel activity inputs and allocation
    basis.**
-   [ ] **P12-H03 --- Add reviewed hotel registry release.**
-   [ ] **P12-H04 --- Implement first hotel methodology.**
-   [ ] **P12-H05 --- Add published-example/golden tests.**
-   [ ] **P12-H06 --- Add hotel API documentation.**

## Ferry and additional travel modes

-   [ ] **P12-F01 --- Research suitable ferry methodology and data
    sources.**
-   [ ] **P12-F02 --- Define ferry activity schema.**
-   [ ] **P12-F03 --- Implement one reviewed ferry methodology only
    after source validation.**
-   [ ] **P12-F04 --- Add golden tests and documentation.**

# Phase 13 --- Future logistics expansion (not MVP)

-   [ ] **P13-01 --- Define logistics activity taxonomy and
    boundaries.**
-   [ ] **P13-02 --- Research freight, shipping, and logistics
    standards/data sources.**
-   [ ] **P13-03 --- Extend activity contracts without changing existing
    travel contracts unnecessarily.**
-   [ ] **P13-04 --- Add one logistics activity only after source and
    licensing review.**
-   [ ] **P13-05 --- Add logistics-specific golden tests and audit
    traces.**

------------------------------------------------------------------------

## Cross-phase release checklist

Before declaring any methodology or activity production-ready:

-   [ ] Exact source release identified.
-   [ ] License and redistribution terms reviewed for intended use.
-   [ ] Inputs and applicability documented.
-   [ ] Emissions boundary and gas basis documented or explicitly marked
    unknown.
-   [ ] Every factor/rule has source evidence.
-   [ ] Methodology-specific implementation reviewed.
-   [ ] Published worked examples encoded as golden tests where
    available.
-   [ ] Independent cross-check completed and discrepancies resolved or
    documented.
-   [ ] Unsupported cases and fallback behavior tested.
-   [ ] Result provenance includes methodology, data, implementation,
    and reference-data versions.
-   [ ] API documentation generated and reviewed.
-   [ ] Release approval recorded.

## Agent execution prompt

Use this instruction when asking a coding agent to execute a task:

> Read `docs/PRD.md`, `docs/ARCHITECTURE.md`, and `docs/TASKS.md` before
> making changes. Execute only the single task ID I specify. First
> inspect the existing repository and identify current conventions and
> relevant files. Do not assume the architecture has already been
> implemented. Propose the smallest safe change, implement it, add
> focused tests, run the relevant checks, and report changed files and
> exact command results. Do not invent emission factors, formulas,
> methodology rules, licenses, or source references. Do not perform
> unrelated refactors or mark later tasks complete. If the task depends
> on an unresolved product or methodology decision, stop and explain the
> missing evidence instead of guessing.
