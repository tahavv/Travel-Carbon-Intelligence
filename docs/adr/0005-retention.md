# ADR 0005: Calculation record persistence and retention

Status: accepted 2026-12-31 (decided by Claude as delegated AI approver, see `registry/DECISIONS.md` for the delegation; research R-07).

## Decision

1. **Every item is persisted by default** (inputs, versions, result) so replay (FR-024) always works. One row in `calculation_records` per item. `request_id` is the response `calculation_id`; the row `id` is the item-level `calculation_id`.
2. **Append-only.** Triggers reject UPDATE, DELETE and TRUNCATE. Corrections are new rows or new releases, never edits.
3. **Full audit trace is always stored**, even when the caller did not ask for `include_audit` (that flag only shapes the response). Without it an audit export could not be produced later.
4. **Invalid input is not stored verbatim.** An item that failed validation keeps only `{type}` as input snapshot plus the error code and message. Raw payloads of rejected items can hold anything.
5. **Provider (external) successes are not stored.** Google TIM data is CC BY-SA 4.0 and the ShareAlike effect of keeping results is not settled. Provider failures are stored (no provider content). Reading a request back returns only retained items. Revisit when the terms are confirmed.
6. **Retention period: indefinite for now.** Records contain no personal data (airport codes, dates, passenger counts, no traveller identity). A deletion policy is required before client data exists (Phase 10 adds `client_id`); until then deleting rows is a manual DBA act that must disable the trigger deliberately, and is recorded.
7. **Replay rules (D1).** `approved` release: recompute with the pinned release and compare to the stored result. `deprecated`/`withdrawn`: return the stored result only, never recompute.
8. **Idempotency stays deferred** (ADR 0003). `idempotency_key` and `client_id` columns exist but are unused until Phase 10.

## Deviation from data-model.md

The CHECK "exactly one of `methodology_release_id`/`provider_key`" applies to `success` rows only. Unsupported/failed rows may have neither (no release was ever resolved). Both set is always rejected.

## Failure behaviour

If persistence is enabled and a success cannot be recorded (for example the release is not in the database because `registry:sync` was not run), the request fails with 500 instead of returning an unrecorded number. A result that cannot be replayed is not served.
