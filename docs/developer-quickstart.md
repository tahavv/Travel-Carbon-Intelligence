# Developer quickstart: API key, first request, audit response

Everything below was run against a local checkout; the scenario log is in
`specs/001-travel-emissions-mvp/proofs/scenarios-live.txt`. Needs Node 22+, pnpm 10, Docker.

## 1. Start the stack

```bash
pnpm install
cp .env.example .env                      # set INTERNAL_API_TOKEN (32+ chars) if you use /internal/*
pnpm db:up && pnpm db:migrate             # Postgres + object storage
pnpm airports:import reference-data/airports/data/airports.csv   # OurAirports CSV, see reference-data/airports/README.md
pnpm registry:sync                        # mirrors approved registry releases into the database
pnpm --filter @travel-emissions/api keys create my-client        # prints the API key ONCE
pnpm dev                                  # http://localhost:3000 (docs at /docs, spec at /openapi.json)
```

`/ready` must answer `{"status":"ready"}`. Without airports, calculations fail with `REFERENCE_DATA_NOT_FOUND`.

## 2. Discover methodologies

```bash
curl -H "Authorization: Bearer $KEY" localhost:3000/v1/methodologies
```

There is no default methodology: every item must name one (`defra`, `ademe`). Pin a release with
`"version"`; without it the newest approved release effective on the travel date is used and an
assumption says so. Human-readable pages per methodology: [`docs/methodologies/`](./methodologies/README.md).

## 3. First calculation, with audit

```bash
curl -H "Authorization: Bearer $KEY" -H 'content-type: application/json' localhost:3000/v1/calculations -d '{
  "options": {"carbon_unit": "kg", "include_audit": true},
  "items": [{"id":"f1","type":"flight","methodology":{"id":"defra","version":"2026"},
             "legs":[{"origin":"CDG","destination":"JFK"}],"passengers":1,"cabin_class":"economy"}]}'
```

Read the response like this:

- `items[].status`: `success`, `unsupported`, `unavailable` or `failed`. A valid envelope is always HTTP 200; a number appears only on `success`.
- `items[].methodology`: `id`, `version` (release) and `implementation_version`.
- `items[].emissions`: `value`, `unit`, `gas_basis`, `lifecycle_scope`, `non_co2_included`. Boundaries may be `unknown`; the API never guesses.
- `items[].audit` (with `include_audit`): `factor_references` (factor id, value, unit, conditions), `source_references` (source id, sheet/row, excerpt), `calculation_steps`, `unit_conversions`, `raw_distance`.
- `total`: a sum only over compatible items; `excluded_items` lists the rest with a reason. `aggregation_status`: `compatible`, `partial`, `incompatible`, `none_summable`.

## 4. Read it back and replay it

```bash
curl -H "Authorization: Bearer $KEY" "localhost:3000/v1/calculations/<calculation_id>?include_audit=true"
curl -H "Authorization: Bearer $KEY" localhost:3000/v1/calculations/<calculation_id>/replay
```

Only the client that created a record can read it. Replay recomputes approved releases and compares with the stored result.

## 5. Errors

Envelope errors are `{code, message, details?}` with HTTP 400/401/404/429. Item errors live in the item (`error.code`):
`INVALID_INPUT`, `UNKNOWN_METHODOLOGY`, `METHODOLOGY_VERSION_NOT_FOUND`, `METHODOLOGY_NOT_APPROVED`,
`UNSUPPORTED_INPUT_COMBINATION`, `REFERENCE_DATA_NOT_FOUND`, `PROVIDER_UNAVAILABLE`, `CALCULATION_FAILED`.
Retried POSTs create a second record: idempotency keys are deferred by decision ([ADR 0003](./adr/0003-idempotency.md)).

## 6. TypeScript SDK

`packages/sdk` wraps the endpoints (`EmissionsClient`, `ApiClientError`); see `packages/sdk/examples/flight.ts`.
The operation table is generated from the API's OpenAPI document (`pnpm --filter @travel-emissions/sdk generate`).

## 7. AI agents (MCP)

`pnpm --filter @travel-emissions/mcp start` serves MCP on stdio with two tools, `list_methodologies` and
`calculate_emissions`. They call the same application service as REST and return the same result
([ADR 0007](./adr/0007-mcp-adapter.md)). It reads the same `.env` (database, airports).
