# ADR 0004: Extraction model selection

Status: **pending a live evaluation (2026-12-31)**.

The extraction pipeline is provider-neutral (`LlmClient`). A candidate is accepted into a draft only if its value
appears in the source blocks it cites, so a model cannot introduce a number that is not in the source.
Nothing extracted is production data without the review procedure.

## Evaluation
`LLM_PROVIDER=... LLM_API_KEY=... LLM_MODEL=... python workers/methodology-extractor/tests/eval/run_eval.py` scores numeric recall, unit accuracy,
citation accuracy, invented values and blockers against the gold set in `tests/gold/` (DEFRA air rows, values verified
when the release was approved). The harness itself is tested with scripted clients. **No live model has been run** (no API key available),
so no model is chosen. Accuracy, cost and reviewer-effort numbers must be recorded here after the first live run.

Providers are chosen at runtime (`LLM_PROVIDER`: anthropic, openai incl. OpenAI-compatible servers, gemini). Anthropic defaults to `claude-sonnet-5-5`; others need `LLM_MODEL`.
