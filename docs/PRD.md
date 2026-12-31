# Product Requirements Document (PRD)

## Travel Emissions Intelligence API

**Status:** Draft for implementation planning\
**Version:** 0.1\
**Primary product:** A methodology-driven travel emissions calculation
API with an AI-assisted methodology research and publishing workflow.

------------------------------------------------------------------------

## 1. Product vision

Build a developer-first API that calculates travel-related
greenhouse-gas emissions using established, explicitly identified
methodologies and versioned source data.

The product should make it possible for travel platforms, booking
systems, reporting products, and AI agents to request emissions
calculations through one consistent interface while retaining the
methodological differences between calculation standards.

The platform's differentiator is not merely returning a CO₂e number. It
is the ability to:

-   Support multiple published methodologies through a consistent API.
-   Explain which methodology, dataset version, inputs, assumptions, and
    factors produced a result.
-   Ingest methodology documents and datasets with AI assistance.
-   Turn extracted information into reviewed, versioned methodology
    releases.
-   Reproduce historical calculations using the exact approved rules and
    data versions originally used.

**Core principle:** AI assists with understanding and maintaining
methodologies. Approved deterministic calculation code and data produce
the numerical result. An LLM must not invent or calculate production
emissions at request time.

## 2. Problem statement

Travel emissions calculations are fragmented across methodologies,
datasets, activity types, and providers. Integrators may need to
understand different inputs and outputs for flights, rail, road
transport, accommodation, and other travel activities.

A single generic formula cannot faithfully represent every methodology.
Even when two methods return kg CO₂e, their boundaries, assumptions,
treatment of non-CO₂ effects, allocation rules, geographic coverage, and
source years may differ.

The product addresses this by providing:

1.  A unified interface over methodology-specific implementations.
2.  A governed methodology registry with source provenance and
    versioning.
3.  A deterministic calculation engine.
4.  A repeatable AI-assisted process for extracting and proposing
    methodology data.
5.  Auditable results with explicit limitations and assumptions.

## 3. Target users and use cases

### Primary users

-   **Travel technology developers:** integrate emissions calculations
    into booking, reservation, and travel management systems.
-   **Travel platforms and aggregators:** calculate and display
    emissions for itineraries and travel products.
-   **Sustainability and reporting teams:** obtain reproducible
    estimates with methodology and source references.
-   **AI agents and developer tools:** request calculations through REST
    APIs or MCP tools.
-   **Methodology reviewers / platform administrators:** inspect source
    documents, review extracted rules, approve releases, and maintain
    the registry.

### Core use cases

1.  A travel platform submits a flight itinerary and requests a result
    under a selected methodology.
2.  A client submits multiple travel activities in one request and
    receives item-level results and a total.
3.  A client requests a specific methodology and version for
    reproducibility.
4.  A client requests audit details to understand the inputs, factors,
    assumptions, and calculation steps.
5.  An administrator uploads a methodology source document and starts an
    extraction job.
6.  AI proposes structured factors, formulas, required inputs,
    conditions, and source references.
7.  A reviewer checks the proposal against the original source and
    approves or rejects it.
8.  An approved registry release passes automated validation and becomes
    available to the calculation engine.
9.  An AI agent invokes the same calculation capabilities through MCP.

## 4. Product principles

1.  **Methodology fidelity over superficial uniformity.** Share API
    conventions, not unsupported assumptions about formulas.
2.  **Deterministic calculations.** The same inputs, implementation
    version, and registry release must produce the same result.
3.  **Explicit provenance.** Every factor and rule must trace to a
    source, version, and page, table, or section where available.
4.  **No silent methodology substitution.** If a selected method cannot
    calculate an activity, return a clear unsupported/unavailable
    result. Do not silently switch to another method.
5.  **Version everything that affects a result.** Record methodology
    release, calculation implementation version, and relevant
    reference-data versions.
6.  **Human approval for methodology publication.** AI extraction
    creates drafts, not trusted production releases.
7.  **Transparent boundaries.** Clearly state whether results cover CO₂
    or CO₂e, TTW or WTW, non-CO₂ effects, and other relevant boundaries
    when the method defines them.
8.  **Reuse before reimplementation.** Integrate suitable existing
    services and libraries where licensing and technical fit permit.
9.  **Build travel first; preserve an extension path.** Avoid premature
    logistics scope while keeping activity and methodology models
    extensible.

## 5. MVP scope

### 5.1 MVP activity coverage

**Initial focus: flights.**

The first useful release should establish the shared platform and
deliver a validated flight calculation capability.

Initial flight work should include:

-   Airport code resolution and normalization.
-   Origin/destination and supported multi-leg itinerary representation.
-   Distance calculation using airport coordinates and
    methodology-specific distance rules.
-   Passenger count and cabin class where required and supported by the
    selected methodology.
-   Methodology-specific input validation and unsupported-input
    reporting.
-   At least one internally implemented methodology with verified
    published examples.
-   A second internally implemented methodology after the first
    calculation contract is stable.
-   An adapter to an existing external flight calculation service such
    as Google Travel Impact Model (TIM), subject to current API
    availability, terms, licensing, and coverage.
-   Explicit handling of external provider failures and limitations.

ADEME and DEFRA are candidate initial internal methodologies based on
the research reviewed. Final selection, versions, source documents, and
reuse permissions must be confirmed before implementation. TIM should
initially be treated as an external provider adapter unless a separate
licensing and data-reuse review authorizes another approach.

### 5.2 Shared platform capabilities

-   Unified calculation request and response contracts.
-   Item-level calculations and request-level totals.
-   Methodology registry with approved releases.
-   Version pinning and reproducible calculation records.
-   Airport reference data and distance service.
-   Unit conversion and input validation.
-   Structured warnings, assumptions, and limitations.
-   Golden tests based on published worked examples.
-   OpenAPI documentation.
-   Docker-based local development and CI test execution.

### 5.3 AI methodology workflow

The MVP should establish the workflow and data contract, even if the
first release supports a limited number of document formats.

-   Source-document registration and metadata.
-   Original document storage with checksum.
-   Parsing of PDF and spreadsheet sources.
-   OCR/vision fallback for scanned or image-based pages.
-   Structured LLM extraction into a draft schema.
-   Page/table/section evidence for extracted values.
-   Schema and plausibility validation.
-   Optional independent model or second-pass cross-check.
-   Human review and approval.
-   Versioned registry release.
-   Automated golden tests before publication.

The extraction workflow is offline/asynchronous. It is not part of the
synchronous calculation request path.

### 5.4 MVP API

Proposed core endpoint:

`POST /v1/calculations`

It accepts an `items[]` array. Each item identifies its activity type
and selected methodology. Shared request options may include output
units and expansion options, but item-specific options must remain
available where methodologies require them.

The API should support:

-   Single-activity requests.
-   Multi-item requests.
-   Explicit methodology selection.
-   Optional methodology version pinning.
-   Item-level results and a request total.
-   Optional audit/trace detail.
-   Clear item-level errors or unsupported statuses.

Exact request and response schemas are defined in `ARCHITECTURE.md` and
may evolve through versioned API contracts.

### 5.5 Initial admin/reviewer experience

A minimal reviewer workflow is in scope; a sophisticated
document-management product is not.

The initial workflow may be implemented through Git pull requests and
generated reports rather than a full custom admin UI:

1.  Inspect extraction draft and source evidence.
2.  Correct or reject extracted values.
3.  Review registry diff.
4.  Run tests.
5.  Approve and publish a release.

A web-based review UI can follow once the registry and review process
are stable.

## 6. User flows

### Flow A --- Calculate a flight

1.  Client sends a flight item with route, passenger details, and
    methodology.
2.  API validates the request against the selected methodology's input
    contract.
3.  Airport resolver normalizes airport identifiers.
4.  Distance service calculates or validates distance according to the
    method's rules.
5.  Methodology dispatcher loads the requested approved registry
    release.
6.  The corresponding deterministic implementation calculates emissions.
7.  API returns emissions, method/version, distance where applicable,
    warnings, and audit references.
8.  If audit detail is requested, response includes the relevant
    calculation trace and source references.

### Flow B --- Calculate a multi-item trip

1.  Client sends multiple items, potentially across supported activity
    types.
2.  API validates each item independently.
3.  Each item is dispatched to its own methodology implementation or
    external provider adapter.
4.  API returns an outcome for each item.
5.  Request total is calculated only from compatible, successfully
    calculated item results.
6.  Partial failures and excluded items are explicitly identified;
    totals must not hide them.

### Flow C --- Add or update a methodology

1.  Administrator registers a source and its metadata.
2.  Ingestion stores the original file and calculates a checksum.
3.  Parser extracts text, tables, and page structure.
4.  AI proposes structured rules and values with evidence references.
5.  Validators detect missing citations, invalid schema, suspicious
    values, and incomplete required fields.
6.  Optional second model/pass flags disagreements.
7.  Reviewer compares proposal with the source and approves or edits it.
8.  A registry release is created with version and source metadata.
9.  CI runs schema checks and golden tests.
10. Release becomes available to the calculation engine only after
    approval and successful validation.

### Flow D --- Reproduce a previous calculation

1.  Client or administrator supplies a calculation ID, or resubmits the
    original inputs with pinned versions.
2.  Platform loads the recorded implementation and registry versions.
3.  Calculation is replayed or the immutable original result is
    retrieved.
4.  Platform returns the original result and its provenance.

### Flow E --- Use calculations from an AI agent

1.  Agent discovers the available calculation tools through MCP.
2.  Agent submits structured activity inputs and an explicit methodology
    choice.
3.  MCP invokes the same application calculation service used by REST.
4.  Agent receives structured results, warnings, and provenance.
5.  MCP does not independently calculate or reinterpret emissions.

## 7. Functional requirements

### Calculation

-   FR-CAL-01: Accept one or more calculation items in a request.
-   FR-CAL-02: Require an activity type and methodology for every item.
-   FR-CAL-03: Validate inputs using methodology-specific schemas.
-   FR-CAL-04: Dispatch calculations to methodology-specific
    implementations.
-   FR-CAL-05: Support methodology version pinning.
-   FR-CAL-06: Return item-level results and a compatible request total.
-   FR-CAL-07: Identify unsupported inputs and unavailable methods
    explicitly.
-   FR-CAL-08: Return units and emissions basis/boundary metadata when
    known.
-   FR-CAL-09: Provide audit details on request.
-   FR-CAL-10: Never silently substitute a methodology.

### Methodology registry

-   FR-REG-01: Store methodology identity, release/version, activity
    type, and status.
-   FR-REG-02: Store factor/rule data and input requirements.
-   FR-REG-03: Store source provenance, effective dates, license
    metadata, and checksums.
-   FR-REG-04: Support draft, review, approved, deprecated, and
    withdrawn states.
-   FR-REG-05: Keep published releases immutable.
-   FR-REG-06: Allow calculation results to reference exact registry
    releases.

### AI extraction

-   FR-AI-01: Parse supported source files into text and tables.
-   FR-AI-02: Extract only information supported by source evidence.
-   FR-AI-03: Require evidence references for every extracted factor or
    rule.
-   FR-AI-04: Represent unknown or absent information as unknown/null,
    not guessed values.
-   FR-AI-05: Validate structured output before review.
-   FR-AI-06: Keep AI proposals separate from approved production
    registry data.
-   FR-AI-07: Record model/provider, prompt/schema version, and
    extraction run metadata.
-   FR-AI-08: Require human approval before publication.

### Operations and developer experience

-   FR-OPS-01: Generate OpenAPI documentation from API schemas.
-   FR-OPS-02: Run tests in CI.
-   FR-OPS-03: Log calculation IDs, versions, and outcomes without
    leaking secrets.
-   FR-OPS-04: Provide health/readiness endpoints.
-   FR-OPS-05: Use API authentication and rate limits before public
    production launch.

## 8. Non-functional requirements

-   **Reproducibility:** identical inputs and pinned versions produce
    identical deterministic results.
-   **Auditability:** result provenance can be followed to approved
    source material.
-   **Correctness:** published worked examples and regression fixtures
    are mandatory release gates.
-   **Extensibility:** new activity types and methodologies can be added
    without changing unrelated calculation implementations.
-   **Availability:** external methodology providers must have timeouts,
    controlled retries, and explicit failure states.
-   **Security:** uploaded documents and API credentials are handled
    securely; no secrets in source control or logs.
-   **Performance:** deterministic calculations should not depend on LLM
    latency.
-   **Maintainability:** schemas, methodology releases, implementations,
    and tests have clear ownership and versioning.
-   **Licensing:** no dataset or methodology is redistributed until its
    applicable terms have been reviewed.

## 9. Explicit non-goals

The MVP will not:

-   Claim that one methodology is universally correct or interchangeable
    with another.
-   Use an LLM to calculate or invent production emissions values.
-   Automatically publish AI-extracted factors without human approval.
-   Silently fall back from one methodology to another.
-   Reproduce SQUAKE's proprietary code, text, datasets, or private
    implementation.
-   Reimplement Google TIM before assessing its API and licensing
    options.
-   Support every transport mode and every country in the first release.
-   Guarantee actual measured emissions for a journey when only
    estimates are available.
-   Build a full sustainability accounting, ESG reporting, offset
    marketplace, or carbon-credit platform.
-   Build a complex multi-tenant admin portal before the calculation and
    registry foundations are proven.
-   Add logistics, freight, shipping, or supply-chain calculations to
    the first flight MVP.
-   Generate and execute arbitrary production code from extracted
    methodology documents.
-   Treat all CO₂e values as comparable without recording boundaries and
    assumptions.

## 10. Success metrics and release gates

### MVP success

-   A client can calculate a supported flight through one documented
    endpoint.
-   At least one internal methodology matches its selected published
    worked examples within a documented tolerance.
-   A second method or provider adapter can be added without redesigning
    the API.
-   Every result identifies the methodology and version used.
-   Audit output can identify the relevant factors, rules, and source
    evidence.
-   Unsupported inputs and provider failures are explicit.
-   CI blocks publication when schema checks or golden tests fail.
-   An AI extraction proposal can be reviewed and promoted without
    modifying the live registry prematurely.

### Quality gates

No methodology is marked production-ready until:

1.  Source and licensing review is recorded.
2.  Required inputs and boundaries are documented.
3.  Every production factor/rule has provenance.
4.  Published examples are encoded as tests where available.
5.  Independent calculations or source examples have been cross-checked.
6.  Limitations and fallback behavior are documented.
7.  A reviewer approves the release.

## 11. Open decisions

These must be resolved during discovery rather than silently assumed:

-   Exact initial ADEME and DEFRA dataset releases and their reuse
    terms.
-   Whether TIM is used only through its external API or whether any
    data reuse is permitted for the intended distribution model.
-   Initial flight scope: direct routes only or multi-leg itineraries in
    the first milestone.
-   Exact emissions boundary and non-CO₂ representation for each
    selected methodology.
-   Whether calculation records are stored by default or only when
    audit/persistence is requested.
-   Initial authentication and tenant model.
-   Whether the first reviewer workflow uses Git pull requests only or a
    minimal internal UI.
-   Hosting provider and object-storage implementation.
-   Supported language and regional localization requirements.

## 12. Product definition of done

A feature is done only when:

-   Its behavior is documented.
-   Its input validation and error behavior are tested.
-   Its unit/integration tests pass.
-   Relevant provenance and version information are preserved.
-   It does not introduce hidden methodology substitution or unsupported
    assumptions.
-   Its API or registry changes are reflected in generated
    documentation.
