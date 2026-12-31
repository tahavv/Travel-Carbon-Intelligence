# Feature Specification: Travel Emissions Intelligence MVP

**Feature Branch**: `001-travel-emissions-mvp`

**Created**: 2026-12-31

**Status**: Draft

**Input**: User description: "Read docs/PRD.md and generate the initial MVP specification for the travel-first product, including user flows, acceptance criteria, and explicit non-goals. Leave implementation stack details out of the spec."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Calculate a flight's emissions under a chosen methodology (Priority: P1)

A travel platform developer submits a flight (origin, destination, passengers, optionally cabin class) and names the methodology they want. They receive the emissions result, the distance used, the methodology and release that produced it, and any warnings or assumptions.

**Why this priority**: This is the core value of the product and the smallest slice that proves the shared contract end to end.

**Independent Test**: Submit a flight that a selected methodology supports, using a published worked example; verify the result matches the published expected value within the documented tolerance and names the methodology and release.

**Acceptance Scenarios**:

1. **Given** a supported flight and an approved methodology release, **When** the client requests a calculation, **Then** the result includes emissions value and unit, distance, methodology identity, release, and implementation version.
2. **Given** a published worked example for the methodology, **When** its inputs are submitted, **Then** the result matches the published value within the documented tolerance.
3. **Given** a flight input the selected methodology cannot handle, **When** the client requests a calculation, **Then** the result is an explicit "unsupported" status naming the reason, with no numeric emissions value and no switch to another methodology.
4. **Given** a request with no methodology selected, **When** it is submitted, **Then** it is rejected as invalid rather than defaulted.
5. **Given** an unrecognised or ambiguous airport code, **When** submitted, **Then** the item reports a clear reference-data error.

---

### User Story 2 - Audit and reproduce a result (Priority: P1)

A sustainability or reporting user asks for audit detail to see which inputs, factors, assumptions, calculation steps, and source references produced a result, and later reproduces the same result from a recorded calculation.

**Why this priority**: Auditability and reproducibility are the stated differentiators of the product and a release gate.

**Independent Test**: Request a calculation with audit detail, then retrieve or replay it by identifier (or by resubmitting inputs with pinned versions) and compare outputs.

**Acceptance Scenarios**:

1. **Given** a calculation requested with audit detail, **When** the result is returned, **Then** it lists factor references, source references (document, page/table/section where available), assumptions, and calculation steps.
2. **Given** a previous calculation identifier, **When** a user asks to reproduce it, **Then** the original result and its recorded methodology release, implementation version, and reference-data versions are returned unchanged.
3. **Given** the same inputs and the same pinned versions, **When** calculated twice, **Then** the results are identical.
4. **Given** a methodology release later superseded, **When** a historical calculation is retrieved, **Then** it still references the release originally used.

---

### User Story 3 - Calculate a multi-item trip with honest totals (Priority: P2)

A client submits several travel items in one request and receives an outcome per item plus a request total that is shown only where it is meaningful.

**Why this priority**: Real trips contain multiple items; partial failure handling and honest aggregation are required by the product principles.

**Independent Test**: Submit a request with one supported, one unsupported, and one item under a different methodology; verify per-item statuses and total qualification.

**Acceptance Scenarios**:

1. **Given** a request with several valid items, **When** calculated, **Then** each item has its own outcome and methodology identity.
2. **Given** one item is unsupported or fails, **When** the request completes, **Then** successful items still return results and the failed item is clearly identified.
3. **Given** items with incompatible units or emissions boundaries, **When** the total is computed, **Then** the total is omitted or explicitly qualified as incompatible; it never silently mixes them.
4. **Given** excluded or failed items, **When** a total is shown, **Then** the response states which items are excluded from it.

---

### User Story 4 - Pin and compare methodologies and releases (Priority: P2)

A client lists available methodologies and releases, reads their inputs, limitations and boundaries, and pins a specific release for reproducibility. Platform adds a second methodology without changing the request contract.

**Why this priority**: Multiple methodologies behind one consistent contract is the product's differentiator; a second method proves the contract.

**Independent Test**: List methodologies, pin a release in a request, then request an unavailable release and a not-approved release.

**Acceptance Scenarios**:

1. **Given** approved methodologies, **When** a client lists them, **Then** each shows identity, activity type, available releases, required/optional inputs, boundaries, and limitations.
2. **Given** a pinned release, **When** calculated, **Then** exactly that release is used.
3. **Given** a release that is unknown or not approved, **When** requested, **Then** the item fails with a clear error and no other release is substituted.
4. **Given** a second methodology or external provider is introduced, **When** clients use it, **Then** the same request and result structure applies, with methodology-specific inputs validated per methodology.

---

### User Story 5 - Use an external flight estimate provider with explicit failure handling (Priority: P3)

A client selects an external provider-based flight methodology. The result is labelled as coming from that provider, and provider failures are reported distinctly from internal failures.

**Why this priority**: Reuse of existing services is a stated principle, but it depends on provider terms and availability confirmed during discovery.

**Independent Test**: Request a calculation through the provider using simulated provider responses, including success, timeout, and error.

**Acceptance Scenarios**:

1. **Given** the provider responds successfully, **When** calculated, **Then** the result is labelled with the provider and its model/version where available, and is not presented as an internal registry release.
2. **Given** the provider is slow or fails, **When** calculated, **Then** the item reports "unavailable" distinct from an internal calculation failure, after bounded waiting and retries.
3. **Given** the provider fails, **When** the item is processed, **Then** no other methodology is substituted.

---

### User Story 6 - Propose, review, and publish a methodology release (Priority: P2)

An administrator registers a source document, starts an extraction, and AI proposes structured factors, rules, required inputs, and conditions with evidence. A reviewer compares the proposal with the source, corrects or rejects it, and approves a release. After automated checks pass, the release becomes available for calculation.

**Why this priority**: Establishes the governed path by which any methodology data reaches production. Required before any release is trusted, but a first release can be seeded through this same process manually.

**Independent Test**: Register a source, run an extraction, review the draft against evidence, approve, and confirm the release becomes calculable only after checks pass while the draft was never calculable.

**Acceptance Scenarios**:

1. **Given** a source document, **When** it is registered, **Then** the original is stored with a checksum, publisher, license-review status, and metadata.
2. **Given** an extraction run, **When** it completes, **Then** every proposed factor or rule has an evidence reference (document, page/table/sheet/row/section), and absent information is recorded as unknown, never guessed.
3. **Given** a draft with missing evidence, invalid structure, or suspicious values, **When** validated, **Then** it is flagged before review and cannot be approved until resolved.
4. **Given** a draft, **When** no recorded approval (human or delegated AI) exists, **Then** it cannot be used for any calculation.
5. **Given** an approved release whose published-example tests fail, **When** publication is attempted, **Then** publication is blocked.
6. **Given** a published release, **When** a correction is needed, **Then** a new release is created and the earlier one is unchanged.
7. **Given** extraction needs a factor not present in the source, **When** the process reaches it, **Then** it stops and requests the missing evidence rather than supplying a value.
8. **Given** the extraction model or run settings, **When** a draft is produced, **Then** the model/provider, prompt and schema versions, and run metadata are recorded.

---

### User Story 7 - AI agent requests calculations (Priority: P3)

An AI agent discovers calculation capabilities, submits structured inputs with an explicit methodology, and receives the same results, warnings, and provenance as any other client.

**Why this priority**: Expands reach to agents without new calculation behavior; depends on the core capability.

**Independent Test**: Submit the same request through the agent interface and the standard programmatic interface; compare results.

**Acceptance Scenarios**:

1. **Given** the agent interface, **When** an agent submits a calculation, **Then** the result is identical to the standard interface for the same input.
2. **Given** an agent submits without an explicit methodology, **When** processed, **Then** it is rejected as invalid.
3. **Given** any request, **When** processed through the agent interface, **Then** no emissions value is produced by interpretation or estimation outside the approved calculation capability.

---

### Edge Cases

- Origin equals destination, or one of the airports is closed or has no coordinates.
- Passenger count of zero, negative, fractional, or unreasonably large.
- Cabin class not defined by the selected methodology.
- Multi-leg itinerary when the selected methodology or the MVP milestone supports only direct routes.
- Methodology requires a distance adjustment; both raw and adjusted distances must be visible in audit.
- Requested output unit differs from the factor unit; conversion must be traceable.
- Pinned release exists but its effective period does not cover the travel date.
- Request totals where only some items have a known gas basis or boundary (reported as `unknown`).
- Duplicate or reused item identifiers within one request.
- Malformed request as a whole versus a single invalid item.
- Source document is scanned, image-based, or has complex tables, and extraction confidence is low.
- Two extracted values conflict, or a second-pass check disagrees with the first.
- Source or dataset license is unreviewed, restricted, or rejected.
- A required published example does not exist for a methodology; production readiness is withheld.

## Requirements *(mandatory)*

### Functional Requirements

**Calculation**

- **FR-001**: The system MUST accept one or more travel items in a single calculation request.
- **FR-002**: The system MUST require an activity type and an explicitly selected methodology for every item. An item lacking either is rejected as an invalid item (item-level `INVALID_INPUT`) while the other items are still processed; only a malformed request envelope (not an object, no `items` array, empty or oversized `items`) rejects the whole request.
- **FR-003**: The system MUST validate each item against the input requirements of its selected methodology and MUST report unsupported inputs and combinations explicitly.
- **FR-004**: The system MUST NOT silently substitute another methodology, release, or generic fallback. A fallback is permitted only when the selected methodology explicitly defines it, and its use MUST be reported.
- **FR-005**: The system MUST return item-level results and a request total only over compatible, successfully calculated items, and MUST identify failed, unsupported, and excluded items.
- **FR-006**: The system MUST return, when known, the unit, gas basis (CO₂ or CO₂e), lifecycle scope (e.g., tank-to-wheel or well-to-wheel), and non-CO₂ treatment; unknown values MUST be reported as unknown.
- **FR-007**: The system MUST support optional pinning of a methodology release and MUST use exactly that release when pinned.
- **FR-008**: The system MUST return structured warnings and assumptions with each item result.
- **FR-009**: The system MUST return audit detail (factors, rules, source references, calculation steps) on request.
- **FR-010**: The system MUST produce the numeric result only from approved calculation logic and approved methodology data; AI MUST NOT calculate or estimate emissions at request time.
- **FR-011**: Identical inputs with identical pinned versions MUST produce identical results.
- **FR-012**: The system MUST convert units centrally and preserve original factor units and the conversion trace in audit detail.

**Flights**

- **FR-013**: The system MUST resolve and normalise airport identifiers and report missing or ambiguous airports explicitly.
- **FR-014**: The system MUST compute flight distance from validated airport coordinates and apply methodology-specific distance rules only where the methodology specifies them, preserving raw and adjusted distances in audit.
- **FR-015**: The system MUST support passenger count and cabin class where the selected methodology requires or permits them.
- **FR-016**: The system MUST deliver at least one internally implemented flight methodology verified against its published worked examples, and a second methodology or provider adapter once the first calculation contract is stable.

**Methodology registry**

- **FR-017**: The system MUST store, for each methodology release: identity, version, activity type, status, effective dates, required and optional inputs, boundaries, limitations, factors and rules with units, and source provenance with license-review status and checksums.
- **FR-018**: The system MUST support draft, review, approved, deprecated, and withdrawn release states and MUST use only approved releases for calculation. Deprecated and withdrawn releases MUST NOT be recomputed; results previously produced with them remain retrievable unchanged.
- **FR-019**: Published releases MUST be immutable; corrections MUST create a new release.
- **FR-020**: Every production factor and rule MUST trace to a source document with a page, table, sheet, row, or section reference where available.
- **FR-021**: Every calculation result MUST reference the exact release and implementation version used, and historical results MUST keep pointing to them.
- **FR-022**: Clients MUST be able to list methodologies and releases and read their inputs, boundaries, and limitations.

**Reproducibility**

- **FR-023**: The system MUST record, per calculation, the normalised inputs, activity type, methodology and release, implementation version, reference-data releases, provider/version where applicable, result, boundary metadata, warnings, assumptions, references, timestamp, and calculation identifier.
- **FR-024**: Users MUST be able to retrieve or replay a prior calculation by identifier and receive its original result and provenance.

**External providers**

- **FR-025**: The system MUST label provider-sourced results as such, MUST NOT present them as an internal release, and MUST report provider failure or timeout as "unavailable" distinct from an internal failure.

**AI methodology workflow**

- **FR-026**: The system MUST register source documents with metadata, license-review status, and an integrity checksum, and retain the original.
- **FR-027**: The system MUST extract text and tables from supported source formats (PDF and spreadsheets) and handle scanned or image-based pages.
- **FR-028**: AI extraction MUST produce drafts only, MUST attach evidence to every proposed factor or rule, MUST record unknown information as unknown, and MUST flag inferred interpretations for reviewer attention.
- **FR-029**: The system MUST validate drafts for structure, units, plausible ranges, missing evidence, and conflicts before review, and MAY run an independent cross-check whose disagreements become review flags.
- **FR-030**: A human reviewer MUST be able to inspect evidence, edit or reject values, and see a diff before approving.
- **FR-031**: A release MUST NOT be published without a recorded approval (human or delegated AI, per constitution v2.0.0) and passing automated checks, including published-example tests.
- **FR-032**: The system MUST record the model/provider, prompt and schema versions, and run metadata for each extraction.
- **FR-033**: Extraction runs MUST be separate from the calculation request path.
- **FR-034**: When a factor, formula, unit, or evidence needed by a task or test is absent, the process MUST stop and request it rather than invent it; test expectations MUST derive from cited published sources.

**Agent access, operations and security**

- **FR-035**: AI agents MUST be able to discover and invoke the same calculation capability, receiving identical results and provenance to other clients.
- **FR-036**: The system MUST publish up-to-date documentation of its programmatic interface and error codes.
- **FR-037**: The system MUST provide health and readiness status.
- **FR-038**: The system MUST log calculation identifiers, versions, and outcomes without exposing secrets or unnecessary personal data.
- **FR-039**: The system MUST apply authentication and rate limiting before public production launch, and MUST keep review and approval functions restricted to authorised users.
- **FR-040**: The system MUST NOT redistribute any dataset or methodology until its terms have been reviewed and recorded.
- **FR-041**: Data models for activities, methodologies, releases, and calculation records MUST be activity-agnostic so new activity types can be added without altering unrelated methodologies, while no non-travel calculation is delivered in this MVP.

### Key Entities

- **Activity Type**: The real-world activity calculated (flight now; rail, car, hotel later; logistics only as a future extension).
- **Methodology**: A named calculation standard or model (e.g., a published national standard or an external provider's model).
- **Methodology Release**: An immutable, versioned set of data, rules, boundaries, limitations, effective period, status, and source references.
- **Calculation Implementation**: Reviewed logic that interprets a release; versioned separately from release data.
- **Source Document**: Original publication or dataset with checksum, publisher, year, and license-review status.
- **Factor/Rule**: A structured value or condition with unit, applicability, scope, and evidence.
- **Evidence Reference**: Location (page, table, sheet, row, section, link) supporting a value.
- **Extraction Run**: One AI-assisted attempt producing a draft, with model, prompt and schema versions and status.
- **Review Decision**: A reviewer's approve, edit, or reject action on a draft.
- **Calculation Request / Item**: The submitted travel activities with methodology selections and options.
- **Calculation Record**: Immutable inputs, versions, result, and audit metadata for replay.
- **Reference Data Release**: A versioned dataset such as airports used in calculations.

## Explicit Non-Goals

The MVP will not:

- Claim that one methodology is universally correct or interchangeable with another.
- Use AI to calculate, estimate, or invent production emissions at request time.
- Publish AI-extracted factors without human approval.
- Silently fall back from one methodology to another, or apply generic default factors.
- Reproduce any third party's proprietary code, text, datasets, or private implementation.
- Reimplement the external flight provider's model before its terms and coverage are assessed.
- Support every transport mode or every country in the first release; flights come first.
- Guarantee measured actual emissions for a journey; results are estimates under a stated method.
- Provide sustainability accounting, ESG reporting, offsetting, or carbon-credit functionality.
- Deliver a multi-tenant administration portal or a sophisticated document-management product before calculation and registry foundations are proven.
- Include logistics, freight, shipping, or supply-chain calculations (models stay extensible for them).
- Generate or execute production code from extracted methodology documents.
- Treat CO₂e values as comparable without recorded boundaries and assumptions.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A client can obtain a supported flight's emissions result through one documented interface in a single request.
- **SC-002**: 100% of the selected published worked examples for the first internal methodology match their published values within the documented tolerance.
- **SC-003**: 100% of results identify the methodology, release, and implementation version used.
- **SC-004**: 100% of requests for unsupported inputs, unapproved or unknown releases, and provider failures return an explicit status and never a numeric result.
- **SC-005**: Zero results are produced by silent methodology substitution or generic fallback, verified across the full test suite.
- **SC-006**: Replaying any recorded calculation returns an identical result and the same recorded versions in 100% of test cases.
- **SC-007**: 100% of audit outputs for the first methodology link each factor to a cited source location.
- **SC-008**: A second methodology or provider adapter is added without changing the request or result structure seen by existing clients.
- **SC-009**: Publication is blocked in 100% of cases where schema checks or published-example tests fail, or where no approval is recorded.
- **SC-010**: An AI-extracted draft can be reviewed and promoted to an approved release without any change to live calculations before approval.
- **SC-011**: Calculation results are returned without dependence on any AI service availability.
- **SC-012**: A reviewer can verify a proposed factor against its source evidence without opening any other tool than the review report and the source document.

## Assumptions

- Primary users are travel technology developers, travel platforms, sustainability/reporting teams, AI agents, and methodology reviewers/administrators.
- Initial scope is flights only; rail, road, accommodation and other travel activities follow in later features.
- Candidate initial internal methodologies are ADEME and DEFRA; exact releases, source documents and reuse permission are confirmed during discovery before any factor is entered. No factor values are defined in this specification.
- The Google Travel Impact Model is treated as an external provider adapter only, subject to current availability, terms, licensing, and coverage.
- The first reviewer workflow uses a reviewable change process with generated reports rather than a dedicated review interface.
- Calculation records are retained to the extent needed for replay; the exact default retention policy and persistence-on-request behavior are decided during planning.
- Whether the first milestone supports multi-leg itineraries or only direct routes is decided during planning; the first release supports direct flights at minimum.
- Authentication and tenant model are decided before public launch; until then the service is non-public.
- Airport reference data comes from a maintained public dataset whose license and quality are verified first.
- Results are estimates; each states its methodology, boundaries and limitations.
- Output language and regional localisation beyond English are out of scope for the MVP.
- Implementation technology choices are governed by the project constitution and recorded in planning artifacts, not in this specification.
