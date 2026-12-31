# Architecture

## Travel Emissions Intelligence API

**Status:** Proposed architecture\
**Version:** 0.1\
**Architecture style:** Modular monolith for the calculation API, with
an asynchronous Python document-processing worker.

------------------------------------------------------------------------

## 1. Architecture overview

The system has two intentionally separated planes.

### A. Methodology intelligence and publishing plane

Responsible for collecting source documents, parsing them, using AI to
propose structured methodology data, validating the proposal, obtaining
human approval, and publishing immutable registry releases.

### B. Calculation plane

Responsible for accepting calculation requests, validating inputs,
resolving reference data, selecting an approved methodology release,
executing deterministic calculation code, and returning reproducible
results.

**The calculation plane must not call an LLM to produce emissions
numbers.**

``` text
                         METHODOLOGY PLANE
  Official sources
       |
       v
  Source depot (object storage + manifests)
       |
       v
  Python ingestion / parsing worker
  (Docling, pdfplumber, spreadsheet parser, OCR)
       |
       v
  LLM structured extraction
       |
       v
  Draft methodology package + evidence
       |
       v
  Schema / range / consistency validation
       |
       v
  Human review (Git PR initially)
       |
       v
  Approved, immutable registry release
       |
       +--------------------------------------+
                                              |
                                              v
                                         CALCULATION PLANE
  REST / MCP --> API --> validation --> methodology dispatcher
                                      |          |
                                      |          +--> deterministic internal method
                                      |          |
                                      |          +--> external provider adapter (e.g. TIM)
                                      |
                                      +--> airport / distance / reference data
                                                 |
                                                 v
                                         result + provenance
                                                 |
                                                 v
                                         audit record / response
```

## 2. Technology stack

### 2.1 Selected direction

The conversation's selected preference is a **hybrid architecture**:

-   TypeScript/NestJS for the public API and application orchestration.
-   Python for document parsing and AI-assisted methodology extraction.
-   PostgreSQL for application metadata, calculation records, and review
    state.
-   Git-versioned YAML/JSON registry releases as the initial source of
    truth for approved methodology packages.
-   S3-compatible object storage for original source documents and
    generated extraction artifacts.
-   Docker for local development and deployment packaging.
-   GitHub Actions for CI.
-   OpenAPI with Scalar or Redoc for API documentation.
-   MCP as an additional interface over the same calculation application
    service.

This choice keeps the API aligned with the existing TypeScript ecosystem
while using Python's document-processing ecosystem where it has a
practical advantage.

### 2.2 Component choices

  -----------------------------------------------------------------------
  Concern                 Proposed technology     Reason
  ----------------------- ----------------------- -----------------------
  Public API              NestJS + TypeScript     Strong contracts,
                                                  modular application
                                                  structure, fits
                                                  existing TypeScript
                                                  experience

  API validation          DTOs + class-validator  Runtime input
                          or Zod                  validation and clear
                                                  API errors

  API schema              OpenAPI                 Stable, generated
                                                  developer contract

  Document worker         Python                  Docling and
                                                  PDF/spreadsheet
                                                  processing ecosystem

  PDF parsing             Docling + pdfplumber    Layout-aware extraction
                                                  plus targeted
                                                  table/text extraction

  Spreadsheet parsing     openpyxl / pandas       Read source workbooks
                                                  and tables

  OCR                     Tesseract, with vision  OCR only where source
                          model fallback          pages are scanned or
                                                  image-based

  LLM extraction          Provider-neutral        Switch models and
                          adapter with JSON       compare extraction
                          Schema structured       quality
                          output                  

  Cross-checking          Optional second         Flag discrepancies; not
                          model/pass              a substitute for human
                                                  approval

  Primary database        PostgreSQL              Relational metadata,
                                                  release lifecycle,
                                                  calculation records

  Registry                YAML/JSON in Git        Reviewable diffs,
                                                  immutable release
                                                  history, simple initial
                                                  deployment

  Source storage          S3-compatible object    Keep original PDFs/XLSX
                          storage                 and extracted artifacts
                                                  outside the database

  Testing                 Vitest/Jest for         Appropriate test tools
                          TypeScript; pytest for  per runtime
                          Python                  

  Property testing        fast-check / Hypothesis Test invariants and
                                                  edge cases

  API docs                OpenAPI + Scalar        Generated, navigable
                                                  API reference

  Local runtime           Docker Compose          Reproducible local
                                                  dependencies

  CI/CD                   GitHub Actions          Validate code,
                                                  registry, and golden
                                                  tests before release

  AI interface            MCP server/adapter      Expose calculation
                                                  tools to AI agents
                                                  without duplicating
                                                  business logic
  -----------------------------------------------------------------------

**Important:** Avoid building a distributed microservice system at the
beginning. Use a modular NestJS application and a separately deployable
Python worker. Split further only when operational or scaling evidence
requires it.

## 3. Repository and folder structure

Proposed monorepo:

``` text
travel-emissions-api/
├── apps/
│   ├── api/                         # NestJS public API
│   │   └── src/
│   │       ├── main.ts
│   │       ├── app.module.ts
│   │       ├── common/
│   │       ├── calculations/
│   │       ├── methodologies/
│   │       ├── reference-data/
│   │       ├── audit/
│   │       ├── health/
│   │       └── providers/
│   │
│   └── mcp/                         # MCP adapter over application services
│       └── src/
│
├── workers/
│   └── methodology-extractor/       # Python document intelligence worker
│       ├── src/
│       │   ├── ingestion/
│       │   ├── parsers/
│       │   ├── extraction/
│       │   ├── validation/
│       │   ├── evidence/
│       │   └── publishing/
│       └── tests/
│
├── packages/
│   ├── contracts/                   # Shared API/event/registry schemas
│   ├── methodology-sdk/             # Registry types and helpers
│   └── test-fixtures/               # Shared golden test fixtures
│
├── registry/
│   ├── schema/
│   ├── flight/
│   │   ├── ademe/
│   │   └── defra/
│   └── README.md
│
├── sources/
│   ├── manifests/
│   └── README.md                    # Source files themselves stored in object storage
│
├── reference-data/
│   └── airports/
│       ├── README.md
│       └── manifest.yaml
│
├── tests/
│   ├── contract/
│   ├── integration/
│   └── golden/
│
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   └── TASKS.md
│
├── infra/
│   ├── docker/
│   └── compose/
│
├── .github/
│   └── workflows/
├── .env.example
├── docker-compose.yml
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

The structure is a starting proposal, not a requirement to create every
folder in the first session. Create directories as their first
implementation task begins.

## 4. Domain model

### 4.1 Core concepts

-   **Activity type:** the real-world activity being calculated, such as
    `flight`, `rail`, `car`, `hotel`, or later `ferry` and logistics
    activities.
-   **Methodology:** a named calculation standard or model, such as
    ADEME, DEFRA, or an external TIM provider.
-   **Methodology release:** an immutable version of the methodology's
    data, rules, source references, and effective period.
-   **Calculation implementation:** reviewed code that interprets the
    selected methodology release.
-   **Source document:** the original publication, dataset, workbook, or
    web source.
-   **Factor/rule:** a structured value or condition extracted from a
    source and used by an implementation.
-   **Evidence reference:** a page, table, row, sheet, section, or URL
    location supporting an extracted value.
-   **Calculation record:** the submitted inputs, selected versions,
    result, and audit metadata.
-   **Extraction run:** an AI-assisted processing attempt that creates a
    draft, never an approved release directly.

### 4.2 Methodology registry document

A registry release should be data-driven but must not attempt to encode
every possible algorithm as a generic formula string.

Illustrative YAML:

``` yaml
schema_version: "1.0"
activity_type: flight
methodology_id: ademe
release: "2025.1"
status: approved

publisher: ADEME
publication_year: 2025
effective_from: "2025-01-01"
effective_to: null

license:
  identifier: "TO_BE_VERIFIED"
  url: null
  redistribution_allowed: false
  review_status: pending

implementation:
  key: flight.ademe
  version: "1.0.0"

inputs:
  required:
    - origin
    - destination
    - passengers
  optional:
    - cabin_class
    - aircraft_type

boundaries:
  gas_basis: CO2e
  lifecycle_scope: "TO_BE_CONFIRMED_FROM_SOURCE"
  non_co2_included: null

factors: []
rules: []

sources:
  - source_id: ademe-base-empreinte-2025
    document_checksum: "sha256:..."
    references:
      - page: 12
        table: "TO_BE_CONFIRMED"

limitations: []
```

This is an illustrative structure. Do not populate production factor
values or boundary claims from placeholders. The schema must be refined
after reviewing actual source documents.

### 4.3 Registry design rules

-   Keep source metadata, factors, conditions, and provenance together
    in a release package.
-   Use stable identifiers for methodologies, releases, factors, and
    sources.
-   Every production factor/rule must have evidence provenance.
-   Include units and dimensional meaning with every numeric factor.
-   Represent effective dates and publication dates separately.
-   Record license review status and permitted uses.
-   Do not use `null`, missing values, or guessed defaults
    interchangeably.
-   Keep implementation code version separate from methodology data
    release.
-   Published releases are immutable; corrections create a new release.
-   A methodology can have multiple releases active for different
    effective periods where its rules require that.
-   Do not assume that every methodology can be represented by distance
    multiplied by a factor.

## 5. Data model

PostgreSQL stores operational metadata and calculation records. The Git
registry stores the approved calculation package initially. Original
files and large extraction artifacts live in object storage.

### 5.1 Suggested tables

#### `methodologies`

  Column          Type           Description
  --------------- -------------- ---------------------------------
  id              UUID           Primary key
  key             text, unique   Stable identifier, e.g. `ademe`
  name            text           Display name
  activity_type   text           e.g. `flight`
  publisher       text           Publishing organization
  description     text           Short description
  created_at      timestamptz    Creation timestamp

#### `methodology_releases`

  Column                   Type                    Description
  ------------------------ ----------------------- --------------------------------------------
  id                       UUID                    Primary key
  methodology_id           UUID                    FK to methodology
  release                  text                    Immutable release identifier
  implementation_key       text                    Code dispatcher key
  implementation_version   text                    Code version
  registry_path            text                    Git/package path
  source_manifest_hash     text                    Hash of release source manifest
  status                   text                    draft/review/approved/deprecated/withdrawn
  effective_from           date                    Effective date, if applicable
  effective_to             date, nullable          End date, if applicable
  approved_at              timestamptz, nullable   Approval timestamp
  created_at               timestamptz             Creation timestamp

Unique constraint: `(methodology_id, release)`.

#### `source_documents`

  Column                  Type                Description
  ----------------------- ------------------- --------------------------------------
  id                      UUID                Primary key
  publisher               text                Source publisher
  title                   text                Document title
  publication_year        integer, nullable   Publication year
  source_url              text, nullable      Original URL
  object_key              text                Object-storage key
  checksum_sha256         text                Original file checksum
  media_type              text                PDF/XLSX/CSV/HTML
  license_identifier      text, nullable      License identifier
  license_url             text, nullable      License reference
  license_review_status   text                pending/approved/restricted/rejected
  created_at              timestamptz         Ingestion timestamp

#### `extraction_runs`

  Column               Type                    Description
  -------------------- ----------------------- ---------------------------------------
  id                   UUID                    Primary key
  source_document_id   UUID                    FK to source
  parser_version       text                    Parser version
  model_provider       text, nullable          LLM provider
  model_name           text, nullable          Model identifier
  prompt_version       text, nullable          Extraction prompt version
  schema_version       text                    Target extraction schema
  status               text                    queued/running/failed/review/approved
  output_object_key    text, nullable          Draft output location
  error_summary        text, nullable          Failure details
  created_at           timestamptz             Start/creation timestamp
  completed_at         timestamptz, nullable   Completion timestamp

#### `calculation_records`

  Column                   Type             Description
  ------------------------ ---------------- ---------------------------------------
  id                       UUID             Primary key
  request_id               UUID             Request grouping ID
  item_id                  text             Stable item identifier within request
  activity_type            text             Flight, rail, etc.
  methodology_release_id   UUID, nullable   Internal release FK
  provider_key             text, nullable   External provider identifier
  implementation_version   text             Code version
  input_snapshot           jsonb            Normalized inputs
  result_snapshot          jsonb            Immutable result
  status                   text             success/unsupported/failed/partial
  created_at               timestamptz      Calculation timestamp

For external providers, store provider model/version metadata when
available. Do not pretend an external result references an internal
registry release if it does not.

#### Optional future tables

-   `review_decisions`
-   `api_clients`
-   `api_keys` (store hashes, never plaintext secrets)
-   `calculation_events`
-   `reference_data_releases`

Avoid implementing all future tables before their workflows exist.

## 6. Calculation engine design

### 6.1 Application flow

``` text
HTTP request
   |
   v
Request schema validation
   |
   v
Normalize activity inputs
   |
   v
Resolve methodology and requested release
   |
   v
Load approved release / provider configuration
   |
   v
Methodology dispatcher
   |
   +--> Internal deterministic implementation
   |
   +--> External provider adapter
   |
   v
Normalize result contract
   |
   v
Persist calculation record (according to retention policy)
   |
   v
Return item results + compatible total
```

### 6.2 Implementation interface

Conceptual TypeScript interface:

``` ts
export interface CalculationContext {
  calculationId: string;
  registryRelease?: string;
  implementationVersion: string;
}

export interface CalculationResult {
  status: "success" | "unsupported" | "unavailable";
  emissions?: {
    value: number;
    unit: "g" | "kg" | "t";
    gasBasis: "CO2" | "CO2e" | "unknown";
    lifecycleScope: "TTW" | "WTW" | "other" | "unknown";
    nonCo2Included: boolean | "unknown";
  };
  distance?: {
    value: number;
    unit: "km";
  };
  warnings: string[];
  assumptions: string[];
  provenance: Record<string, unknown>;
}

export interface ActivityCalculator<TInput> {
  calculate(
    input: TInput,
    context: CalculationContext
  ): Promise<CalculationResult>;
}
```

This is a conceptual contract. Refine it to represent
methodology-specific output boundaries without forcing unsupported
metadata into every method.

### 6.3 Critical engine rules

-   Each methodology implementation owns its actual formula and
    interpretation.
-   Registry data supplies factors, bands, parameters, and conditions
    where appropriate.
-   Do not build an unrestricted formula evaluator.
-   Do not generate production calculation code automatically from LLM
    output.
-   Do not infer missing factors or apply generic fallbacks.
-   A fallback is allowed only when the selected methodology explicitly
    defines it.
-   Return warnings and assumptions as structured fields.
-   Normalize units centrally, but preserve original factor units and
    conversion trace.
-   Calculate totals only where values have compatible units and
    sufficiently compatible meaning. If methods or boundaries differ,
    report item results and clearly qualify or omit the aggregate.

## 7. API design

### 7.1 Main endpoint

`POST /v1/calculations`

Illustrative request:

``` json
{
  "items": [
    {
      "id": "flight-1",
      "type": "flight",
      "methodology": {
        "id": "ademe",
        "version": "2025.1"
      },
      "origin": "TUN",
      "destination": "CDG",
      "passengers": 1,
      "cabin_class": "economy"
    }
  ],
  "options": {
    "carbon_unit": "kg",
    "include_audit": true
  }
}
```

The fields above are an initial contract proposal, not a claim that
every methodology accepts the same inputs. Use discriminated unions by
activity type and methodology-specific validation.

Illustrative response:

``` json
{
  "calculation_id": "calc_...",
  "status": "success",
  "total": {
    "value": 0,
    "unit": "kg",
    "aggregation_status": "compatible"
  },
  "items": [
    {
      "id": "flight-1",
      "type": "flight",
      "status": "success",
      "methodology": {
        "id": "ademe",
        "version": "2025.1",
        "implementation_version": "1.0.0"
      },
      "emissions": {
        "value": 0,
        "unit": "kg",
        "gas_basis": "CO2e",
        "lifecycle_scope": "unknown",
        "non_co2_included": "unknown"
      },
      "distance": {
        "value": 0,
        "unit": "km"
      },
      "warnings": [],
      "assumptions": [],
      "audit": {
        "factor_references": [],
        "source_references": [],
        "calculation_steps": []
      }
    }
  ]
}
```

Zero values are placeholders in this example and must never be used as
real fallback outputs.

### 7.2 Additional endpoints

  -------------------------------------------------------------------------------------------
  Method                  Endpoint                                    Purpose
  ----------------------- ------------------------------------------- -----------------------
  GET                     `/v1/methodologies`                         List available
                                                                      methodologies

  GET                     `/v1/methodologies/:id`                     Methodology details and
                                                                      supported inputs

  GET                     `/v1/methodologies/:id/releases`            Available releases

  GET                     `/v1/methodologies/:id/releases/:version`   Release metadata and
                                                                      limitations

  GET                     `/v1/airports/search`                       Resolve/search airport
                                                                      identifiers

  GET                     `/health`                                   Liveness

  GET                     `/ready`                                    Readiness including
                                                                      required dependencies
  -------------------------------------------------------------------------------------------

Admin/extraction endpoints should be private and can be added after the
initial registry workflow is established:

  ----------------------------------------------------------------------------------------
  Method                  Endpoint                                 Purpose
  ----------------------- ---------------------------------------- -----------------------
  POST                    `/internal/sources`                      Register a source
                                                                   document

  POST                    `/internal/extractions`                  Start an extraction run

  GET                     `/internal/extractions/:id`              Inspect extraction
                                                                   status and draft

  POST                    `/internal/releases/:id/submit-review`   Submit a draft for
                                                                   review

  POST                    `/internal/releases/:id/approve`         Approve a release, with
                                                                   authorization

  POST                    `/internal/releases/:id/publish`         Publish after
                                                                   CI/approval gates
  ----------------------------------------------------------------------------------------

Do not expose internal review endpoints publicly without authentication
and authorization.

### 7.3 Error model

Use stable machine-readable error codes, for example:

-   `INVALID_INPUT`
-   `UNKNOWN_ACTIVITY_TYPE`
-   `UNKNOWN_METHODOLOGY`
-   `METHODOLOGY_VERSION_NOT_FOUND`
-   `METHODOLOGY_NOT_APPROVED`
-   `UNSUPPORTED_INPUT_COMBINATION`
-   `REFERENCE_DATA_NOT_FOUND`
-   `PROVIDER_UNAVAILABLE`
-   `CALCULATION_FAILED`
-   `INCOMPATIBLE_AGGREGATION`

For multi-item requests, prefer item-level status/errors so one
unsupported item does not obscure successful results. Define
request-level failure behavior for malformed envelopes separately.

## 8. Flight reference data and distance

### Airport reference data

Use a maintained airport dataset such as OurAirports as a starting
source, subject to verifying data quality and license/attribution
requirements for the intended use.

Store:

-   IATA code where available.
-   ICAO code where available.
-   Airport name.
-   Latitude and longitude.
-   Country/region.
-   Source and dataset release.
-   Active/closed or validity status where available.

Normalize codes and handle ambiguous/missing airports explicitly.

### Distance service

-   Implement great-circle distance using validated airport coordinates.
-   Treat the distance formula as a shared utility, not a universal
    methodology rule.
-   Apply methodology-specific distance uplift, routing, or distance
    adjustments only where that methodology specifies them.
-   Preserve raw and adjusted distance in audit data when both are used.
-   Do not assume great-circle distance alone is the correct methodology
    distance.

## 9. AI extraction pipeline

### 9.1 Pipeline stages

1.  **Register:** store source metadata, license review state, and
    source checksum.
2.  **Parse:** Docling/pdfplumber for PDF; spreadsheet parser for
    XLSX/CSV; OCR or page image processing when needed.
3.  **Segment:** split source into relevant sections/tables while
    retaining page/sheet/row references.
4.  **Extract:** ask an LLM for schema-constrained structured output.
5.  **Ground:** attach evidence for each extracted factor, formula,
    condition, and input requirement.
6.  **Validate:** schema checks, unit checks, numeric ranges, missing
    evidence, duplicate/conflicting factors, and consistency checks.
7.  **Cross-check:** optionally run an independent model/pass;
    disagreements become review flags.
8.  **Review:** human reviewer compares values to the source and
    approves or edits the draft.
9.  **Test:** generate/update golden fixtures and run calculation tests.
10. **Publish:** create immutable registry release only after approval
    and CI success.

### 9.2 Extraction output requirements

Each extracted value should include, where applicable:

-   Stable candidate identifier.
-   Value and unit.
-   Factor meaning and dimensional basis.
-   Activity and applicability conditions.
-   Geographic and temporal scope.
-   Required/optional input conditions.
-   Source document identifier and checksum.
-   Page, table, sheet, row, or section reference.
-   Evidence excerpt or structured table coordinates.
-   Extraction confidence/validation flags, clearly distinguished from
    correctness.
-   Unknown fields represented as unknown/null.

### 9.3 AI safety and reliability rules

-   The model may only extract or interpret information supported by the
    supplied source.
-   The model must not invent missing factors, formulas, units, or
    source citations.
-   The model must distinguish explicit source content from inferred
    interpretation.
-   Any inferred interpretation must be flagged for reviewer attention.
-   A second model is a discrepancy detector, not an authority.
-   No LLM-generated value enters the approved registry without review.
-   Keep prompts and output schemas versioned.
-   Retain extraction logs sufficient to reproduce the draft process,
    subject to privacy and retention policy.

## 10. Existing projects and reuse strategy

The research reviewed these candidates:

  ---------------------------------------------------------------------------
  Project/source              Intended use            Caution
  --------------------------- ----------------------- -----------------------
  Google Travel Impact Model  External flight         Confirm current API
                              estimate adapter;       terms, availability,
                              methodology reference   coverage, and CC BY-SA
                                                      implications before
                                                      data reuse

  `bartvm/flight-emissions`   Study existing flight   Verify current
                              methodology             maintenance, source
                              implementations and     versions, and license
                              test ideas              of code and each
                                                      dataset

  Docling                     PDF/document parsing    Validate extraction
                                                      against original pages

  pdfplumber                  Targeted PDF text/table Complex/scanned tables
                              extraction              may need other
                                                      processing

  OurAirports                 Airport reference data  Verify license,
                              starting point          completeness, and
                                                      update process

  `gn0e-scope3-sdk`           Study Scope 3           Check activity
                              calculator/MCP design   coverage, code quality,
                              patterns                license, and
                                                      maintenance

  ADEME Base Empreinte        Candidate internal      Review exact release,
                              methodology/data source license, and source
                                                      details

  DEFRA/DESNZ conversion      Candidate internal      Review exact release,
  factors                     methodology/data source applicability, and
                                                      license

  ICAO methodology            Methodology reference   Do not assume
                                                      underlying data or
                                                      implementation can be
                                                      redistributed

  HCMI                        Candidate accommodation Confirm current
                              methodology             standard, factors, and
                                                      usage terms

  ACRISS                      Vehicle classification  Classification is not
                              reference               itself an emissions
                                                      methodology
  ---------------------------------------------------------------------------

Reuse code only after checking repository license and dependencies.
Reuse data only after separately checking dataset terms. An open-source
code license does not automatically license the data bundled with that
code.

## 11. Versioning and reproducibility

A calculation result should capture:

-   Normalized input snapshot.
-   Activity type.
-   Methodology identifier.
-   Methodology release/version.
-   Calculation implementation version.
-   Reference-data release(s), such as airport dataset version.
-   External provider/model/version where applicable.
-   Output value and unit.
-   Emissions basis and boundary metadata.
-   Warnings, assumptions, and unsupported conditions.
-   Source/factor references.
-   Timestamp and calculation identifier.

Approved registry releases are immutable. A correction creates a new
release. Historical records must continue to point to the release
originally used.

## 12. Testing strategy

### Unit tests

-   Distance calculations and edge cases.
-   Unit conversions.
-   Airport normalization.
-   Methodology-specific formula branches.
-   Required/optional input validation.
-   Explicit fallback behavior.
-   Aggregation compatibility.

### Golden tests

For every methodology:

-   Encode official worked examples as fixtures.
-   Record source reference and expected result.
-   Define tolerances based on source rounding and published precision.
-   Block release if golden tests fail.

### Property and invariant tests

Examples:

-   Increasing passenger count behaves according to the selected
    methodology's allocation rules.
-   Unit conversion preserves physical quantity.
-   Invalid or unsupported inputs never produce a successful numeric
    result.
-   A pinned release always resolves to the same registry content.
-   No calculation uses a draft or unapproved release.
-   Aggregation never silently mixes incompatible units or boundaries.

Do not assume every intuitive mathematical property applies to every
methodology; encode only properties justified by the method.

### Integration tests

-   REST request to deterministic calculation result.
-   REST request to external provider adapter with mocked provider
    responses.
-   Registry release loading and approval-state enforcement.
-   Calculation record persistence and replay.
-   Python extraction output validation against shared schema.
-   CI release pipeline.

### Extraction evaluation

Create a small gold set of representative source pages/tables. Compare
model output to manually verified values, including exact numeric
values, units, applicability, and citations. Select models based on
measured accuracy, cost, and review burden rather than general benchmark
rankings.

## 13. Security and operational decisions

-   Keep LLM/API credentials in environment secrets or a secret manager.
-   Do not commit source documents unless their license and repository
    visibility permit it.
-   Validate uploads by file type, size, and content; scan files where
    appropriate.
-   Keep internal extraction and approval endpoints private.
-   Store API keys as hashes.
-   Apply timeouts and bounded retries to external providers.
-   Use idempotency keys for calculation requests if clients need safe
    retries.
-   Log identifiers and outcomes, not secrets or unnecessary personal
    data.
-   Define retention and deletion policy for calculation inputs and
    source documents.
-   Monitor external provider errors separately from internal
    calculation errors.
-   Make registry release publication an explicit CI-controlled action.

## 14. Key decisions and rationale

  -----------------------------------------------------------------------
  Decision                            Why
  ----------------------------------- -----------------------------------
  Hybrid TypeScript API + Python      Fits the selected TypeScript
  extraction worker                   preference while using Python's
                                      document tooling

  Modular monolith first              Faster to build and easier to
                                      reason about than early
                                      microservices

  Deterministic calculation code      Reproducibility, auditability, and
                                      control over numerical outputs

  AI extraction offline               Keeps model latency and uncertainty
                                      out of the calculation request path

  Human approval                      Prevents extraction mistakes from
                                      becoming production factors

  Git-versioned registry initially    Reviewable diffs, history, and
                                      simple release workflow

  PostgreSQL for operational records  Relational integrity plus JSON
                                      snapshots for variable
                                      inputs/results

  Object storage for original sources Efficient storage of PDFs,
                                      spreadsheets, and parser artifacts

  Methodology-specific                Prevents false assumptions that all
  implementations                     methods share one formula

  TIM as an adapter initially         Reuses an existing service and
                                      avoids unnecessary early
                                      reimplementation

  Flights first                       Flight calculation has substantial
                                      input and methodology complexity;
                                      it validates the core architecture

  MCP over the same application       Makes calculations available to
  service                             agents without duplicating logic

  No silent fallback                  Preserves methodological integrity
                                      and user trust
  -----------------------------------------------------------------------

## 15. Architecture definition of done

The architecture is implemented adequately for the first release when:

-   REST and MCP use the same application calculation service.
-   A methodology can be added through a registry release and a reviewed
    implementation without changing unrelated methods.
-   Only approved releases can be used.
-   Results record the exact versions and provenance needed for replay.
-   The AI worker can create a draft package but cannot publish
    directly.
-   The calculation path works without an LLM dependency.
-   Golden tests gate methodology release.
-   External provider failure is distinguishable from internal
    calculation failure.
