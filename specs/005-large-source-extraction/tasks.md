# Tasks 005

- [X] T001 Tests first: filter, chunker, cost guard, merge/conflict, resume, CSV, usage, cancel (`tests/test_large_sources.py`)
- [X] T002 Relevance pre-filter with per-sheet/per-rule stats (`ingestion/relevance.py`)
- [X] T003 Block context (section/header/super-header) in spreadsheet, CSV and PDF normalisation
- [X] T004 Token-budget chunker, no header separation, overlap only on table continuation (`ingestion/chunker.py`)
- [X] T005 Plan + cost guard with estimate in the failure message; replaces the 400-block limit (`ingestion/plan.py`)
- [X] T006 Per-chunk extraction, progress, cancel between chunks, chunk cache + migration 1000000000030
- [X] T007 Merge: collapse identical, keep conflicts flagged; per-value validation unchanged
- [X] T008 Provider usage capture; estimated vs actual tokens
- [X] T009 CSV parser (encoding, delimiter, header context, record numbers)
- [X] T010 API: csv content check, per-run settings, 10 MB upload test
- [X] T011 Console: csv allow-list, topic keywords, pre-filter/chunk/token panels, stepper progress (+ tests)
- [X] T012 CLI `plan`; `blocks` message updated
- [X] T013 Stub LLM: ADEME layout, `STUB_FAIL_AFTER`, `STUB_DELAY_MS`, usage
- [X] T014 Proofs under `proofs/` (plan output, 3 real-file runs, resume after outage and after worker kill, screenshots)
