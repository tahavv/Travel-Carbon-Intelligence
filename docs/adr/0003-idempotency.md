# ADR 0003: Idempotency keys

Status: **deferred (2026-12-31)**.

Calculations are deterministic and currently stateless, so repeating a request is safe and returns the same numbers
(only `calculation_id` differs). An idempotency key matters only once results are persisted (T114-T116) and clients
need the same `calculation_id` on retry. No product decision requires it for the MVP, so nothing is implemented.
Revisit with persistence: scope the key per API client and request body hash, store the first response, return it on replay.

## Decision recorded for milestone 001 (T069), 2027-01-01

**Not implemented: deferred by decision.** Persistence now exists (T114-T116) and `calculation_records.idempotency_key`
is UNIQUE with `client_id`, but neither the spec nor the PRD requires idempotent POSTs in the MVP: no functional
requirement or success criterion mentions it. `POST /v1/calculations` therefore ignores an `Idempotency-Key` header
(the optional header in `contracts/openapi.yaml` is accepted and has no effect; a retry creates a second record with
a new `calculation_id`; numbers are identical). Revisit when a client needs exactly-once semantics: scope per API
client + request-body hash, store the first response, return it on replay, and 409 `STATE_CONFLICT` when the same key
is reused with a different body.
