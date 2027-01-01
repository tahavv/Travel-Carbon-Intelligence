# Plan 005

Worker (`workers/methodology-extractor/src`):
- `evidence/normalize.py`: `Block.ctx` (context block indices); spreadsheet/CSV/PDF rows record section + header (+ super-header) ; cell text on one line.
- `parsers/spreadsheet.py`: CSV decoding + delimiter detection.
- `ingestion/relevance.py` (filter), `chunker.py` (budget, packing, overlap), `plan.py` (plan + cost guard), `merge.py` (per-chunk result + merge).
- `extraction/extract.py`, `validation/cross_check.py`: optional `indices` (global block ids of the chunk); a cited id outside the chunk is refused.
- `extraction/llm_client.py`: providers expose `usage` (tokens) when reported; wrappers forward it.
- `ingestion/pipeline.py`: parse stage = parse + pre-filter + plan + guard; extract stage loops over chunks with cache; `runner.py`/`pg_store.py`: `progress`, `check_cancel`, `stage_progress`, `PgChunkCache`.
- Migration `1000000000030_chunk-results.sql`.
API: csv content check accepts Windows-1252 text; optional run settings `topic_keywords`, `max_chunks`, `max_estimated_tokens` (kept on rerun).
Admin: csv allow-list, topic keyword field, parse/extract panels, stepper chunk progress.

Decisions (no user questions asked):
1. Cache key, not run id, so `retry`/`rerun` (which create a new run) resume.
2. Progress inside the `extract` stage (stage enum unchanged); live details via `stage_progress`.
3. Limits/topic as per-run settings + worker env, not new global `pipeline_settings` keys (would change the settings contract and its tests).
4. Unit terms alone do not keep a row (trains also use passager.km); air freight is excluded by default.
5. Block ids stay global so evidence needs no translation.
