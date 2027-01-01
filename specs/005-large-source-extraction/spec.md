# Spec 005: Extract from large real sources without manual cutting

**Problem.** Uploading a real methodology file failed in the worker: `1514 blocks exceeds the 400-block limit: split the source first`.
Real files (ADEME changelog xlsx 3 MB / 1514 rows, ADEME Base Carbone CSV 10.7 MB / 18,617 records, DEFRA full set 3,195 rows) must be
uploadable as they are, with optimal LLM context and cost, and the same trust guarantees.

## Requirements
- **FR-1 Pre-filter (deterministic, no LLM).** Before any model call, blocks are scored against a topic (default: air travel,
  FR + EN, accent/case-insensitive). Mode keywords keep a block; a unit (`passenger.km`, `pkm`, `passager.km`) keeps it only with an
  air/cabin term; any number on a row of a topic-named sheet keeps it; air-freight rows are excluded. Each kept row carries its
  context (section title, table header, super-header) as extra blocks. The stage log states kept/dropped counts per sheet and per rule.
  Topic keywords are a per-run setting (`topic_keywords`, console Sources form); defaults otherwise.
- **FR-2 Chunking + cost guard.** Kept blocks are packed into chunks by an estimated-token budget (chars/3.5; default 12k input tokens,
  table by model prefix, run setting `chunk_token_budget`). A row never leaves its header; tables stay whole when they fit, else split at
  row boundaries with a 1-row overlap; small tables share a chunk. The 400-block limit is replaced by `max_chunks` (40) and
  `max_estimated_tokens` (600k, doubled by a cross-check model): settings or env `EXTRACT_MAX_CHUNKS`/`EXTRACT_MAX_TOKENS`; exceeding them fails the parse stage with the estimate.
- **FR-3 Per-chunk extraction.** Sequential, provider retries as before, progress `chunk i/N` in logs, stepper and stage details; completed
  chunks are persisted (`extraction_chunk_results`, keyed by source+prompt+models+chunk text+evidence refs) so a retry/rerun does not call the model again for them.
  Candidates are merged: identical ones collapse, differing ones stay and the existing conflict check flags them. All per-value validation
  (value in its cited block, unit, range, conflict, cross-check per chunk) is unchanged; the worker never publishes; per-call traces unchanged.
- **FR-4 CSV.** Encoding (UTF-8/BOM, else Windows-1252) and delimiter detected; record 1 is the header; one block per record, row = CSV record
  number, header attached as context. Console and API accept csv for extraction; a 10.7 MB upload passes the default 25 MB limit.
- **FR-5 Console.** Run page shows pre-filter stats, estimate after parse, chunk progress, estimated vs actual tokens (provider usage when reported).
- **FR-6 CLI.** `ingestion.cli blocks|excerpt` unchanged; new `plan <file>` dry run (no LLM, no key).

## Out of scope
Global (pipeline_settings) defaults for the new settings; reaping runs whose worker died (operator marks them failed, then retries).
