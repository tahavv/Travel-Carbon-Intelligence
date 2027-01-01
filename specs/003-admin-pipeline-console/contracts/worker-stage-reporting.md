# Contract: Worker Stage Reporting (Python worker → Postgres)

The worker never calls the API; it writes through `PgStore` in the same database. This contract
fixes what it writes so the API can render it.

## Claim

`claim_next()` claims the oldest `queued` run only while
`count(status = 'running') < pipeline_settings.max_parallel_runs` (default 1 if unset), sets
`status = 'running'`, `started_at = now()`, and returns `QueuedRun(id, source_id, settings)`.
`settings` (the snapshot on the run row) selects model, prompt version, OCR.

## Heartbeat

Each poll loop: `INSERT … ON CONFLICT (worker_id) DO UPDATE SET seen_at = now()`.

## Stages

For each of `parse`, `extract`, `validate`, `draft`, in order:

1. `stage_start(run_id, stage)` → upsert `extraction_run_stages` row `status = running, started_at = now()`.
2. `log(run_id, stage, level, message)` any number of times (message ≤ 4000 chars, never request
   headers or credential values).
3. `stage_end(run_id, stage, status, details)` with `status ∈ succeeded | failed` and `details` per
   [data-model.md](../data-model.md#extraction_run_stages).

`upload` stage row is written `succeeded` at claim time with `{ checksum, media_type }` (source was
already registered and checksum re-verified in `make_pipeline`).

On failure in stage S: S `failed` with `{ error }`, remaining worker stages written `skipped`, then
`finish(run_id, 'failed', …)` as today.

## Cancellation check

Before each `stage_start`, the worker reads `cancel_requested_at`; if set, it writes the current and
remaining stages `skipped`, logs `info "cancelled by request"`, and calls `finish(run_id, 'cancelled')`.

## Finish

`finish` accepts `review | failed | cancelled` and updates only `WHERE id = $1 AND status = 'running'`
(so a run already `cancelled` is never overwritten). Existing artifact keys and model fields
unchanged.

## LLM calls

Each model call in Extract (and cross-check) writes `extractions/<run>/llm/NNN-request.json` and
`NNN-response.json` to object storage using the existing trace wrapper format, and appends
`{ n, request_key, response_key, ms }` to the Extract stage `details.calls`. Request files contain the
prompt and blocks only, never headers or API keys.
