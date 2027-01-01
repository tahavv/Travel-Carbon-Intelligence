# Contract: Admin / Internal API

All endpoints under `/internal/*` are guarded by `InternalAccessGuard`: valid `x-internal-token`
(actor `service`) **or** valid `tcx_admin` session cookie (actor `admin`). Otherwise
`401 UNAUTHORIZED`. Errors use the existing envelope `{ error: { code, message, details? } }`.
Bodies are JSON (`application/json` only). IDs are uuids; a non-uuid id → `400 INVALID_INPUT`.
All responses containing logs or LLM bodies are redacted (research R7). Internal endpoints stay
excluded from the public production API description (spec 002).

## Auth (`/admin/auth/*`, no guard except where noted)

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/admin/auth/login` | `{ email, password }` | 204, sets `tcx_admin` cookie (HttpOnly, Secure in prod, SameSite=Strict, Path=/, 12 h) | 401 bad credentials or disabled (same message for both); 429 after 10 failures / 15 min per email+IP |
| POST | `/admin/auth/logout` | — | 204, session deleted, cookie cleared | — |
| GET | `/admin/auth/me` | — | 200 `{ id, email, display_name }` | 401 |

## Sources

| Method | Path | Notes |
|---|---|---|
| POST | `/internal/sources` | **existing**; unchanged body; adds audit `source.upload` when `created: true` |
| GET | `/internal/sources?limit&cursor` | new: list `{ items: [{ id, publisher, title, media_type, checksum_sha256, license_review_status, created_at, run_count }], next_cursor }` |
| GET | `/internal/sources/:id` | new: one source + its runs (id, status, created_at) |

## Runs

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/internal/extractions` | **existing** `{ source_document_id }` + optional `{ settings?: { model?, prompt_version?, ocr_enabled? } }` | 202 run row incl. `settings` snapshot | 404 source; 409 licence rejected; 400 setting not allowed |
| GET | `/internal/extractions/:id` | **existing**, unchanged | | |
| GET | `/internal/runs?status&source_id&limit&cursor` | — | 200 `{ items: [Run], next_cursor, worker: { available, last_seen_at } }` | 400 bad status |
| GET | `/internal/runs/:id` | — | 200 `RunDetail` | 404 |
| GET | `/internal/runs/:id/logs?after=<seq>&stage&limit≤500` | — | 200 `{ items: [{ seq, stage, level, message, at }], last_seq }` | 404 |
| GET | `/internal/runs/:id/llm/:n/:part` (`part` = request\|response) | — | 200 redacted JSON body; `?offset&limit` for paging large bodies | 404 |
| POST | `/internal/runs/:id/cancel` | — | 200 `{ id, status }` (`cancelled` if was queued, `running` + `cancel_requested: true` if running) | 409 if terminal |
| POST | `/internal/runs/:id/retry` | — | 202 new Run (`parent_run_id` = id, same settings) | 409 unless `failed` or `cancelled` |
| POST | `/internal/runs/:id/rerun` | `{ settings: { model?, prompt_version?, ocr_enabled? } }` | 202 new Run | 400 setting not allowed; 409 source licence rejected |
| GET | `/internal/runs/compare?a=<id>&b=<id>` | — | 200 `{ rows: [{ candidate_id_a, candidate_id_b, kind, meaning, value_a, value_b, unit_a, unit_b, same }] }` matched by (kind, meaning, unit, conditions) | 400 different sources |

`RunDetail`:
```json
{
  "id": "uuid", "source": { "id": "uuid", "title": "…", "publisher": "…", "license_review_status": "pending" },
  "status": "queued|running|failed|review|approved|rejected|cancelled",
  "settings": { "model": "…", "prompt_version": "…", "ocr_enabled": true },
  "parent_run_id": null, "created_by": "…", "created_at": "…", "started_at": null, "completed_at": null,
  "queued_for_s": 12, "error_summary": null, "cancel_requested": false,
  "stages": [
    { "stage": "upload|parse|extract|validate|draft|review|publish",
      "status": "waiting|running|succeeded|failed|skipped",
      "started_at": null, "ended_at": null, "duration_ms": null, "details": {} }
  ]
}
```
`review` stage: `running` while undecided candidates remain, `succeeded` when run is approved/rejected,
details `{ total, decided, accepted, rejected, unknown }`. `publish` stage: `succeeded` when a release
linked via `review_decisions.extraction_run_id` is `approved`, details `{ release_id, release }`;
otherwise `waiting`. After a failure, later stages are `skipped`.

## Review

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| GET | `/internal/runs/:id/values` | — | 200 `{ items: [{ candidate_id, kind, value, unit, meaning, conditions, evidence: [...], flags: [...], decision: null \| ValueDecision }] }` | 404; 409 run has no draft |
| PUT | `/internal/runs/:id/values/:candidateId/decision` | `{ decision: accept\|reject\|unknown, note?, checks?: string[], expected_version: int }` | 200 `ValueDecision`; run moves to approved/rejected when last candidate decided | 404 candidate; 409 run not in `review`; 409 `STATE_CONFLICT` version mismatch with `details.current` |

`ValueDecision`: `{ candidate_id, decision, approver, approver_type, checks, note, version, decided_at }`.
Admin actor: `approver` = session display_name, `approver_type = human`, `checks` defaults to
`["evidence reviewed"]`. Service actor must send `approver` and `approver_type` (delegated AI path;
`checks` required non-empty for `ai`). There is deliberately no field for a replacement value.

## Releases (existing, extended)

| Method | Path | Change |
|---|---|---|
| GET | `/internal/releases?status` | new: list releases with latest decision |
| POST | `/internal/releases/:id/submit-review` | unchanged + audit |
| POST | `/internal/releases/:id/decisions` | body `reviewer` ignored for admin actor (session used); adds optional `approver_type`, `checks`; `approve` refused 409 if `extraction_run_id` run has undecided values |
| POST | `/internal/releases/:id/publish` | unchanged rules (CI passed, licence, standing approval) + audit |

## Settings

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| GET | `/internal/settings` | — | 200 `{ values: { default_model, default_prompt_version, ocr_enabled, max_parallel_runs }, allowed: { models: [], prompt_versions: [], max_parallel_runs: { min: 1, max: 16 } } }` | |
| PATCH | `/internal/settings` | any subset of the four keys | 200 new values; one audit `setting.change` per changed key `{ old, new }` | 400 value not allowed (details list allowed values) |

## Audit

| Method | Path | Success |
|---|---|---|
| GET | `/internal/audit?action&object_type&object_id&limit&cursor` | 200 `{ items: [{ id, actor, action, object_type, object_id, details, at }], next_cursor }` |

## Console static hosting

- `GET /admin/*` serves the built console (`apps/admin/dist`) with SPA fallback to `index.html`;
  served only when `ADMIN_CONSOLE=on`. Response headers: `Content-Security-Policy: default-src 'self'`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
