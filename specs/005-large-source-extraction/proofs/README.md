Live stack: compose project `tci005` (Postgres 5445, SeaweedFS 8345), API :3045, worker + stub LLM (`scripts/stub-llm-server.mjs`, NOT a model; no paid LLM was called). Real files from `sources/files/`. Script: `run-proofs.mjs`.
- `plan-output.txt`: `ingestion.cli plan` for the 3 real files (no limit hit).
- `e2e-ademe-changelog.txt`, `e2e-ademe-csv.txt` (10.7 MB upload through the API), `e2e-defra-full-set.txt`: upload, run to `review`, chunk progress, stage details, stage log.
- `resume-1-provider-outage.txt` → `resume-2-retry.txt`: provider outage after 5 chunks, run failed; Retry reuses 5 chunks, 10 stub requests only.
- `resume-3-worker-killed-run.txt` → `resume-4-retry-after-kill.txt`: worker process killed mid-run (6 chunks persisted), orphaned run marked failed by the operator (SQL), Retry reuses 6, 1 request.
- `ui-*.png`: run page parse panel (pre-filter), extract panel (tokens), retried run with reused chunks, Sources form.
Note: the stub's candidates for ADEME carry few distinguishing conditions, so the conflict blockers in those runs are real merge/validation output on stub data, not model quality.
