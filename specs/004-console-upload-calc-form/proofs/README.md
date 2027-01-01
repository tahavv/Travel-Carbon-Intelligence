Live run on compose project `tci004` (Postgres 5444, SeaweedFS 8344), API :3044 with `ADMIN_CONSOLE=on`, worker with stub LLM (`scripts/stub-llm-server.mjs`).
- `api-run.txt` / `api-run.json`: upload + start, upload-check error, descriptors, airport typeahead, calculations (DEFRA, ADEME, TIM unavailable), console-vs-/v1 parity, error envelope. Script: `run-proofs.mjs`.
- `worker-run.txt`: run ended in `review` with model `stub`, prompt `v1` (input is a SYNTHETIC workbook, `make-synthetic-xlsx.py`: plumbing only).
- `ui-upload-start.png`, `ui-calc-typeahead.png`, `ui-calc-result-ademe.png`, `ui-calc-tim-unavailable.png`: browser screenshots (`ui-calc-result-ademe.png` was taken before a fix that stops late search answers reopening the list).
