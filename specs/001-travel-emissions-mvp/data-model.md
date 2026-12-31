# Data Model: Travel Emissions Intelligence MVP

Operational data in PostgreSQL; approved methodology content in Git registry packages (see [contracts/registry-release.schema.json](./contracts/registry-release.schema.json)); source files and artifacts in object storage. No factor values are defined here.

## Conventions

- Primary keys: UUID. Timestamps: `timestamptz` UTC. Enumerations as `text` with `CHECK` constraints.
- Immutable tables (`calculation_records`, approved `methodology_releases` content hash) are protected from UPDATE/DELETE by triggers or permissions.
- `NULL`, "unknown", and "not applicable" are distinct: boundary fields use the explicit string `unknown`; nullable columns mean "not applicable/not yet".
- Activity-agnostic: `activity_type` is a value, not a table per activity.

## Tables

### methodologies
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| key | text UNIQUE | stable, e.g. `ademe` (value only after source confirmed) |
| name | text | |
| activity_type | text | `flight` first |
| kind | text | `internal` \| `external_provider` |
| publisher | text | |
| description | text | |
| created_at | timestamptz | |

### methodology_releases
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| methodology_id | uuid FK | |
| release | text | immutable identifier |
| implementation_key | text | dispatcher key |
| implementation_version | text | |
| registry_path | text | package path in Git |
| package_hash | text | sha256 of package content; verified on load |
| source_manifest_hash | text | |
| status | text | `draft\|review\|approved\|deprecated\|withdrawn` |
| effective_from | date NULL | |
| effective_to | date NULL | |
| publication_date | date NULL | separate from effective dates |
| license_review_status | text | `pending\|approved\|restricted\|rejected` |
| approved_at | timestamptz NULL | |
| approved_by | text NULL | |
| created_at | timestamptz | |

UNIQUE `(methodology_id, release)`. CHECK: `status='approved'` ⇒ `approved_at` and `approved_by` NOT NULL and `license_review_status` ∈ (`approved`,`restricted`). Only `approved` releases are calculable (constitution Principle V). `deprecated` and `withdrawn` releases are never recomputed; historical results that used them stay retrievable from their stored `calculation_records.result_snapshot`.

State transitions: `draft → review → approved → deprecated`; `draft|review|approved → withdrawn`. No transition out of `approved` content; corrections = new release row.

### source_documents
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| publisher, title | text | |
| publication_year | int NULL | |
| source_url | text NULL | |
| object_key | text | storage key |
| checksum_sha256 | text UNIQUE | |
| media_type | text | `pdf\|xlsx\|csv\|html` |
| license_identifier, license_url | text NULL | |
| license_review_status | text | `pending\|approved\|restricted\|rejected` |
| created_at | timestamptz | |

### extraction_runs
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| source_document_id | uuid FK | |
| parser_version | text | |
| model_provider, model_name | text NULL | |
| prompt_version | text NULL | |
| schema_version | text | extraction-draft schema version |
| status | text | `queued\|running\|failed\|review\|approved\|rejected` |
| output_object_key | text NULL | draft package |
| report_object_key | text NULL | review report |
| validation_flags | jsonb | missing evidence, ranges, conflicts, cross-check disagreements |
| error_summary | text NULL | |
| created_at, completed_at | timestamptz | |

### review_decisions
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| extraction_run_id | uuid FK | |
| methodology_release_id | uuid FK NULL | |
| reviewer | text | |
| decision | text | `approve\|reject\|request_changes` |
| notes | text NULL | |
| created_at | timestamptz | |

### reference_data_releases
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| dataset | text | `airports` |
| release | text | |
| source_url, checksum_sha256 | text | |
| license_review_status | text | |
| loaded_at | timestamptz | |

### airports
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| reference_release_id | uuid FK | |
| iata, icao | text NULL | indexed |
| name | text | |
| latitude, longitude | double precision | validated range |
| country, region | text NULL | |
| status | text | `active\|closed\|unknown` |

UNIQUE `(reference_release_id, iata)` where iata not null.

### calculation_records
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | the `calculation_id` |
| request_id | uuid | groups items |
| item_id | text | client item id, unique per request |
| activity_type | text | |
| methodology_release_id | uuid NULL | internal only |
| provider_key | text NULL | external only |
| provider_version | text NULL | |
| implementation_version | text | |
| reference_release_ids | uuid[] | |
| input_snapshot | jsonb | normalized |
| result_snapshot | jsonb | immutable |
| status | text | `success\|unsupported\|unavailable\|failed` |
| error_code | text NULL | |
| client_id | text NULL | caller identity; NULL until client auth exists (Phase 10) |
| idempotency_key | text NULL | UNIQUE `(client_id, idempotency_key)` where key not null |
| created_at | timestamptz | |

CHECK: exactly one of `methodology_release_id`, `provider_key` NOT NULL. UNIQUE `(request_id, item_id)`. External results never reference an internal release.

### Deferred (create only when workflow exists)
`api_clients`, `api_keys` (hash only), `calculation_events`, extraction `work_queue` (if polling table is separated from `extraction_runs`).

## Registry package entities (file-based)

Defined in [registry-release.schema.json](./contracts/registry-release.schema.json): release identity, status, publisher/dates, license review, implementation key/version, inputs (required/optional), boundaries (`gas_basis`, `lifecycle_scope`, `non_co2_included`, each may be `unknown`), `factors[]` (id, value, unit, meaning, conditions, scope, evidence), `rules[]`, `sources[]` (checksum, references), `limitations[]`.

Validation rules:
- Every factor/rule has ≥1 evidence reference; every factor has a unit.
- `status: approved` requires license review `approved|restricted` and no `TO_BE_CONFIRMED`/placeholder tokens.
- Published package content is immutable; hash recorded.

## Extraction draft entities (file-based)

Defined in [extraction-draft.schema.json](./contracts/extraction-draft.schema.json): candidates with value/unit/meaning/conditions/scope, evidence (source checksum, page/table/sheet/row/section, excerpt), `inferred` flag, validation flags, and `unknown` markers. A draft cannot be loaded by the calculation plane.

## Relationships

```text
methodologies 1─* methodology_releases *─* source_documents (via release package manifest)
source_documents 1─* extraction_runs 1─* review_decisions
methodology_releases 1─* calculation_records
reference_data_releases 1─* airports
```
