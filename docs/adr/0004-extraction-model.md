# ADR 0004: Extraction model selection

Status: **pending a live evaluation (2026-12-31)**.

The extraction pipeline is provider-neutral (`LlmClient`). A candidate is accepted into a draft only if its value
appears in the source blocks it cites, so a model cannot introduce a number that is not in the source.
Nothing extracted is production data without the review procedure.

## Evaluation
`workers/methodology-extractor/tests/eval/run_eval.py anthropic:<model>` scores numeric recall, unit accuracy,
citation accuracy, invented values and blockers against the gold set in `tests/gold/` (DEFRA air rows, values verified
when the release was approved). The harness itself is tested with scripted clients. **No live model has been run** (no API key available),
so no model is chosen. Accuracy, cost and reviewer-effort numbers must be recorded here after the first live run.

Default until then: `claude-sonnet-5-5` for extraction, a different model for the optional cross-check.
