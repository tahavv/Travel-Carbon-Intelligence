# Data Model: Admin Pipeline Console

Postgres, via new `node-pg-migrate` SQL migrations in `apps/api/migrations/`. Existing tables are
extended, not replaced. Registry files are untouched.

## New tables

### admin_users
| Column | Type | Rules |
|---|---|---|
| id | uuid PK | default gen_random_uuid() |
| email | text UNIQUE NOT NULL | lower-cased |
| display_name | text NOT NULL | used as approver name |
| password_hash | text NOT NULL | scrypt, format `scrypt$N$r$p$salt$hash` |
| disabled_at | timestamptz NULL | disabled users cannot log in; sessions revoked |
| created_at | timestamptz NOT NULL | now() |

### admin_sessions
| Column | Type | Rules |
|---|---|---|
| token_hash | text PK | SHA-256 of cookie token; raw token never stored |
| admin_id | uuid FK admin_users NOT NULL | |
| expires_at | timestamptz NOT NULL | created_at + 12 h |
| created_at | timestamptz NOT NULL | |

### extraction_run_stages
| Column | Type | Rules |
|---|---|---|
| run_id | uuid FK extraction_runs | PK (run_id, stage) |
| stage | text | `upload` `parse` `extract` `validate` `draft` |
| status | text | `waiting` `running` `succeeded` `failed` `skipped` |
| started_at / ended_at | timestamptz NULL | ended_at ≥ started_at |
| details | jsonb NOT NULL default '{}' | per stage, see below |

Review and Publish are not stored here; they are derived from `value_decisions` and the release state.

Stage `details` shape:
- parse: `{ blocks, ocr_pages, unread_pages: [] }`
- extract: `{ model_provider, model_name, prompt_version, calls: [{ n, request_key, response_key, ms }] }`
- validate: `{ flags: [{ candidate_id, code, severity, message }] }`
- draft: `{ output_key, report_key, candidates }`
- any failed stage: `{ error }` (≤ 500 chars, same as `error_summary`)

### extraction_run_logs
| Column | Type | Rules |
|---|---|---|
| seq | bigserial PK | monotonic cursor for `?after=` |
| run_id | uuid FK NOT NULL | index (run_id, seq) |
| stage | text NOT NULL | one of the stage values |
| level | text NOT NULL | `debug` `info` `warning` `error` |
| message | text NOT NULL | ≤ 4000 chars; redacted on read |
| at | timestamptz NOT NULL | now() |

### value_decisions
| Column | Type | Rules |
|---|---|---|
| run_id | uuid FK extraction_runs | PK (run_id, candidate_id) |
| candidate_id | text | must exist in the run's draft |
| decision | text NOT NULL | `accept` `reject` `unknown` |
| approver | text NOT NULL | admin display_name or AI agent name |
| approver_type | text NOT NULL | `human` `ai` |
| checks | text[] NOT NULL | what was checked; ≥1 entry for `ai` |
| note | text NULL | |
| version | integer NOT NULL | starts 1; +1 per change (optimistic concurrency) |
| decided_at | timestamptz NOT NULL | |

### pipeline_settings
| Column | Type | Rules |
|---|---|---|
| key | text PK | `default_model` `default_prompt_version` `ocr_enabled` `max_parallel_runs` |
| value | jsonb NOT NULL | model/prompt ∈ env allow-list; ocr boolean; max_parallel_runs int 1–16 |
| updated_at | timestamptz NOT NULL | |

### admin_audit_log
| Column | Type | Rules |
|---|---|---|
| id | bigserial PK | |
| actor | text NOT NULL | admin display_name (id in details) or `service` |
| action | text NOT NULL | `source.upload` `run.start` `run.cancel` `run.retry` `run.rerun` `value.decide` `release.decide` `release.publish` `setting.change` `admin.login` |
| object_type / object_id | text NOT NULL | |
| details | jsonb NOT NULL | e.g. `{ old, new }` for settings |
| at | timestamptz NOT NULL | index (at desc), (object_type, object_id) |

### worker_heartbeats
| Column | Type | Rules |
|---|---|---|
| worker_id | text PK | hostname:pid |
| seen_at | timestamptz NOT NULL | available when < 30 s old |

## Changed tables

### extraction_runs
- status CHECK adds `cancelled`.
- `settings jsonb NOT NULL DEFAULT '{}'` — snapshot at creation: `{ model, prompt_version, ocr_enabled }`.
- `parent_run_id uuid NULL REFERENCES extraction_runs` — retry/rerun link.
- `cancel_requested_at timestamptz NULL`.
- `started_at timestamptz NULL` — set by claim.
- `created_by text NULL` — admin display_name or `service`.

### review_decisions
- `approver_type text NOT NULL DEFAULT 'human' CHECK (approver_type IN ('human','ai'))`.
- `checks text[] NOT NULL DEFAULT '{}'`.

## Run state transitions

```text
queued ──claim──▶ running ──ok──▶ review ──all values decided──▶ approved | rejected
  │                 │  └──error──▶ failed
  │                 └──cancel requested, checked between stages──▶ cancelled
  └──cancel──▶ cancelled
```

- Only the worker moves `queued → running → review|failed|cancelled`; `finish` never overwrites
  `cancelled`.
- Only the API moves `review → approved|rejected` (when no candidate is undecided; `approved` if ≥1
  accept).
- Retry/rerun never mutate a run; they create a new `queued` run with `parent_run_id`.
- Value decisions allowed only while status is `review`.

## Validation rules (from spec)

- Upload: existing rules (`decodeUpload`: type, size, content) + required metadata (FR-003).
- Duplicate: `checksum_sha256` UNIQUE, existing endpoint returns `created: false` (FR-004).
- Decision: candidate exists in draft; `expected_version` matches (FR-017); no replacement value
  field exists in the contract (FR-014).
- Setting: value in allow-list / range (FR-018).
- Release approve decision: refused while referenced run has undecided candidates (FR-016).
