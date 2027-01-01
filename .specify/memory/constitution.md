# Travel Carbon Intelligence Constitution

Source documents: `docs/PRD.md` and `docs/ARCHITECTURE.md`. This constitution distills their
non-negotiable rules. If those documents conflict with this constitution, this constitution wins
until amended.

## Core Principles

### I. Split Stack: TypeScript/NestJS API, Python Document Worker (NON-NEGOTIABLE)

The public API, application orchestration, calculation dispatch, and MCP adapter MUST be written
in TypeScript on NestJS. AI extraction, document parsing, OCR, and extraction validation MUST be
written in Python. Neither runtime may take over the other's role: no emissions calculation in the
Python worker, no document/LLM extraction in the NestJS API. Architecture stays a modular monolith
plus one separately deployable worker; further splitting requires documented operational evidence.

Rationale: keeps API contracts strongly typed while using Python's document-processing ecosystem.

### II. Deterministic Calculations Only (NON-NEGOTIABLE)

Emissions numbers MUST come from reviewed, deterministic code applied to approved registry data.
The same inputs, implementation version, and registry release MUST yield the same result. The
calculation path MUST NOT call an LLM, MUST NOT depend on LLM availability or latency, and MUST NOT
use an unrestricted formula evaluator or code generated from LLM output. Each methodology
implementation owns its formula; no universal "distance x factor" assumption.

### III. AI-Assisted, Recorded-Approval Methodologies (NON-NEGOTIABLE)

AI MAY propose methodology data (factors, rules, inputs, conditions) only as drafts with evidence.
Every extracted value MUST carry a source reference (document checksum plus page/table/sheet/row/
section). Unknown or absent information MUST be represented as unknown/null, never guessed. A
recorded approval MUST exist before any value enters an approved registry release. The approver
may be a human or an AI agent acting under the product owner's delegation (granted 2026-12-31);
the approval record MUST name the approver, state whether it is human or AI, and list what was
checked. The approver MUST be a separate step from the extraction that produced the draft. The
product owner may override or revoke any approval by publishing a new release. Published releases are immutable; corrections create
a new release. CI (schema checks and golden tests) MUST pass before publication. The worker MUST
NOT publish directly.

### IV. No Invented Data: Stop and Ask (NON-NEGOTIABLE)

Agents and developers MUST NEVER invent, estimate, or "placeholder" emission factors, units,
boundaries, or methodology rules to make a task, build, or test pass. This includes test fixtures
and golden tests: expected values MUST come from a cited published source. If source evidence or a
factor is missing, work MUST stop and the missing evidence MUST be requested from the user.
Placeholders in schemas or examples (e.g. `TO_BE_CONFIRMED`, zero values) MUST NOT reach a
calculation path or approved release. No silent methodology substitution and no generic fallback;
a fallback is allowed only if the selected methodology explicitly defines it. Unsupported inputs
return an explicit unsupported/unavailable status.

### V. Provenance, Versioning, and Reproducibility

Every result MUST record: methodology and release, implementation version, reference-data
release(s), external provider/version where applicable, normalized inputs, emissions basis and
boundary (gas basis, TTW/WTW, non-CO2 treatment), warnings, assumptions, and source/factor
references. Implementation code version is separate from methodology data release. Only approved
releases may be used for calculation. Totals MUST be computed only from compatible items; partial
failures and excluded items MUST be visible. Unknown boundary metadata is stated as `unknown`.

### VI. Travel First, Extensible for Logistics

Scope is travel, with flights first. Logistics, freight, shipping, and supply-chain calculations
MUST NOT be implemented in the travel MVP. Data models (activity type, methodology, release,
registry schema, calculation records) MUST remain activity-agnostic so new activity types and
methodologies can be added without modifying unrelated implementations. Extensibility is achieved
through modeling, not speculative code: no unused abstractions for logistics.

### VII. Test-Gated, Reuse-Aware Delivery

Published worked examples MUST be encoded as golden tests and gate every methodology release.
Features require validation and error-path tests; tests live per runtime (Vitest/Jest, pytest) and
use property tests only for invariants justified by the methodology. External providers (e.g. TIM)
MUST have timeouts, bounded retries, explicit failure states, and mocked integration tests. Existing
libraries and services SHOULD be reused over reimplementation, but code and data licenses MUST be
reviewed separately and recorded before any dataset is redistributed.

### VIII. Operable Surfaces: Admin Console and API Sandbox

The admin console is a TypeScript web client over the API, not a third runtime for domain logic
(Principle I unchanged). It MUST hold no calculation, extraction, or approval logic: every action
(document upload, worker trigger, review, approval, configuration) MUST go through authenticated
API endpoints that enforce the rules, and approvals made in the console MUST produce the same
recorded approval as any other path (Principle III). Worker runs MUST be observable as a pipeline:
each stage persists server-side its status, timestamps, logs, and for LLM calls the model, prompt
version, and input/output references, so the console renders stored run state rather than
inferring it. Logs and traces shown in any UI MUST redact secrets, keys, and tokens. Console
configuration changes MUST be recorded (who, when, old and new value) and MUST NOT alter published
releases or the calculation path.

The public API reference (Scalar) MAY be exposed in production as a sandbox only if calls require
authentication, internal extraction/approval endpoints are absent from the production spec,
sandbox credentials are scoped and rate-limited, and user customization is locked (no arbitrary
server URLs, no persisted credentials). Developer conveniences such as a prefilled or persisted
token MUST be enabled only outside production, sourced from an uncommitted environment variable,
and rejected by production configuration checks.

Rationale: admins need to operate and audit the document pipeline without weakening the approval
and provenance guarantees, and a public sandbox must not become an unauthenticated entry point.

## Technology & Data Constraints

- Stack: NestJS/TypeScript API, Python worker, PostgreSQL (metadata, calculation records, review
  state), Git-versioned YAML/JSON registry (initial source of truth), S3-compatible object storage
  for source documents, Docker Compose locally, GitHub Actions CI, OpenAPI documentation, and a
  TypeScript admin console consuming the API (Principle VIII).
- REST and MCP MUST share one application calculation service; MCP MUST NOT calculate or reinterpret
  emissions independently.
- Registry: stable identifiers, units on every numeric factor, separate effective and publication
  dates, license review status recorded, `null`/missing/default never used interchangeably.
- Security: no secrets in source control or logs; API keys stored as hashes; internal extraction and
  approval endpoints private and authenticated; uploads validated by type, size, and content;
  production API sandbox authenticated and locked; dev-only credential conveniences rejected in
  production.
- Source documents MUST NOT be committed unless license and repository visibility permit.

## Development Workflow & Quality Gates

- A methodology is production-ready only when: source and license review recorded; inputs and
  boundaries documented; every factor/rule has provenance; published examples encoded as tests;
  results cross-checked; limitations documented; a recorded approval exists (human or delegated AI).
- Initial review workflow is Git pull request with generated diff/report; PRs MUST state which
  principles they touch and confirm no invented data.
- A feature is done only when behavior is documented, validation and error paths are tested, tests
  pass, provenance/version info is preserved, no hidden methodology substitution exists, and
  generated OpenAPI/registry documentation is updated. Console features additionally require
  their API endpoints to be tested for authorization and error paths, and worker-pipeline
  features MUST persist the stage/log data the console displays.
- When a task requires missing source evidence, the implementer MUST stop and ask instead of
  proceeding with assumptions.

## Governance

This constitution supersedes other practices. Amendments require a written proposal, reviewer
approval, a migration/impact note for affected specs, plans, and tasks, and a version bump:
MAJOR for removed or redefined principles, MINOR for new or materially expanded principles or
sections, PATCH for clarifications. Principles marked NON-NEGOTIABLE may be amended only with
explicit product-owner approval recorded in the amendment. Every PR and spec/plan review MUST
verify compliance; any deviation MUST be justified in writing in the plan's complexity/exception
section. `docs/PRD.md` and `docs/ARCHITECTURE.md` provide supporting guidance and open decisions.

**Version**: 2.1.0 | **Ratified**: 2026-12-31 | **Last Amended**: 2027-01-01
