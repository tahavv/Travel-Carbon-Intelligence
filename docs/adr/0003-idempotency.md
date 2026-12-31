# ADR 0003: Idempotency keys

Status: **deferred (2026-12-31)**.

Calculations are deterministic and currently stateless, so repeating a request is safe and returns the same numbers
(only `calculation_id` differs). An idempotency key matters only once results are persisted (T114-T116) and clients
need the same `calculation_id` on retry. No product decision requires it for the MVP, so nothing is implemented.
Revisit with persistence: scope the key per API client and request body hash, store the first response, return it on replay.
