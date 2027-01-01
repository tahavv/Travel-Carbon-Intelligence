# Validation report: milestone 001 (T143, T146)

Run 2027-01-01 on a clean local stack (docker compose project `tci001`, Postgres 17, SeaweedFS), branch `m001-finish`,
real registry (DEFRA 2026, ADEME V23.6), real OurAirports data (12,083 airports, sha256 3d01d6ac...), migrations 0-4 applied,
`pnpm registry:sync` (2 releases), API started with `pnpm --filter @travel-emissions/api start`, no LLM variable set.
Raw output: [`proofs/`](./proofs). The live run is [`proofs/scenarios-live.txt`](./proofs/scenarios-live.txt)
(script: `apps/mcp/scripts/run-scenarios.mjs`, result `ALL PASSED`, 20 assertions).

## Scenario results (quickstart S1-S13)

| # | Result | How it was run | Evidence |
| --- | --- | --- | --- |
| S1 | PASS | Live POST, DEFRA 2026, CDG-JFK economy | `success`; methodology `defra`, release `2026`, `implementation_version` 1.0.0; distance 5834.15 km; 376.24 kg CO2e (1 pax) |
| S2 | PARTIAL (see note) | `golden.spec.ts`: 9 tests pass | The sources publish **no** numeric worked example (`SELECTION.md` of both methodologies), so the fixtures are derived (factor x distance) and labelled so. No published value was ever checked. Not a failure of the build; a standing evidence gap. |
| S3 | PASS | Live | Item without methodology: `failed`/`INVALID_INPUT`, other item calculated, total `partial` with excluded id; body without `items`: 400 `INVALID_INPUT` |
| S4 | PASS | Live | `ZZZ` airport: `failed`/`REFERENCE_DATA_NOT_FOUND`, no `emissions` |
| S5 | PASS, input changed | Live | The spec's example (multi-leg) is now supported by DEFRA. Used ADEME 20-50 seats on CDG-JFK (no published factor): `unsupported`/`UNSUPPORTED_INPUT_COMBINATION`, no number, no fallback |
| S6 | PASS | Live | `include_audit`: factor and source references (sheet `Business travel- air`, row 33). GET by id with audit equals the POST result (deep equal; only JSON key order differs after jsonb storage); `/replay` returns 200 |
| S7 | PASS, input changed | Live | supported DEFRA + unsupported ADEME + ADEME 101-220: per-item `success,unsupported,success`; `total.aggregation_status` `partial`, 2 excluded ids (unsupported item; ADEME boundary `unknown` cannot be added to DEFRA) |
| S8 | PASS | Live + `registry.spec.ts` | `/v1/methodologies` lists `ademe`, `defra`; pinned `2026` used; release `9999`: `METHODOLOGY_VERSION_NOT_FOUND`. `METHODOLOGY_NOT_APPROVED` for a draft: `registry.spec.ts` "rejects a draft release" (no draft exists in the live registry) |
| S9 | PASS | `tim-provider.spec.ts`: 9 tests | success (labelled provider provenance), timeout, 503 with bounded retries, `unavailable` on failure, no fallback to another methodology. Mocked HTTP only: TIM was never called live (no key) |
| S10 | PASS (structural) | `review.spec.ts` + `pytest workers/methodology-extractor` (34 pass) | Every candidate carries evidence; unknown stays unknown; review endpoints, approval gate. Live LLM extraction was **not** re-run (no LLM access; HANDOFF section 10 item 2) |
| S11 | PASS | `registry.spec.ts`, `review.spec.ts` | Draft release is not calculable (`METHODOLOGY_NOT_APPROVED`); release becomes approved only with review + approval + licence + CI |
| S12 | PASS | Tampered copy of the registry | Changing one DEFRA factor: `lint:registry` exits 1 ("content changed after publication; create a new release"); golden test cannot load the registry ([`proofs/S12-ci-blocks-bad-release.txt`](./proofs/S12-ci-blocks-bad-release.txt)). `registry.yml` runs both |
| S13 | PASS | Live, MCP server spawned over stdio (`apps/mcp`) vs REST | Same request: identical result ignoring `calculation_id`, including audit; invalid envelope rejected. Also `apps/mcp/test/mcp.spec.ts` (6 tests) |

Deviations, stated: S5 and S7 use an ADEME limitation instead of multi-leg because DEFRA multi-leg was implemented after the
quickstart was written. S2 cannot be satisfied with the evidence that exists.

## Success criteria

| SC | Status | Evidence |
| --- | --- | --- |
| SC-001 one request, one interface | Met | S1 |
| SC-002 published worked examples within tolerance | **Not verifiable** | No published numeric example exists for either methodology. Derived fixtures pass 7/7 (`golden.spec.ts`). Needs user-supplied published examples (gate G-1 evidence) |
| SC-003 methodology, release, implementation version on 100% of results | Met | S1; `envelope.contract.spec.ts`; every success item in the live log |
| SC-004 no number for unsupported/unapproved/provider failure | Met | S3, S4, S5, S8, S9; `unsupported-input.spec.ts` (10 cases) |
| SC-005 no silent substitution | Met | `unsupported-input.spec.ts`, `tim-provider.spec.ts` "no silent fallback", S5 |
| SC-006 replay identical | Met | `records.spec.ts` (replay of approved release matches; non-approved not recomputed), S6 |
| SC-007 audit links factor to source location | Met | S6 (sheet, row, excerpt per factor); `golden.spec.ts` |
| SC-008 second methodology/provider added without changing the result structure | Met | ADEME and TIM share the contract; `activity-agnostic.spec.ts` (T071d) |
| SC-009 publication blocked on failing checks or missing approval | Met | S12, `review.spec.ts` approval gate |
| SC-010 draft promoted with no live change before approval | Met | S11, `review.spec.ts`, `registry.spec.ts` |
| SC-011 no AI dependency in calculation | Met | `no-llm-in-calc-path.spec.ts`; live run had no LLM configured |
| SC-012 reviewer verifies a factor from the review report + source | Partly | Every candidate carries source evidence (S10) and the generated pages show each factor with its cell. Reviewer time/usability was not measured |

Result: 10 met, 1 partly (SC-012), 1 not verifiable with available evidence (SC-002).

## Generated documentation (T146)

- OpenAPI (`/openapi.json`) is generated from the Zod contracts; `GET /v1/calculations/{calculationId}` was missing and is now documented.
- `docs/methodologies/` is generated from the registry (`pnpm docs:methodologies`); a test fails when it drifts.
- SDK operation table is generated from the OpenAPI document; a test fails when it drifts.

## Quality gates

`pnpm check` (format, lint, lint:registry, typecheck, test, build): exit 0, [`proofs/pnpm-check.txt`](./proofs/pnpm-check.txt).
Tests: contracts 18, methodology-sdk 12, api 146 (with DATABASE_URL set; 20 of them skip without a database), mcp 6, sdk 4.
Not run here: GitHub Actions on GitHub, live LLM extraction, live TIM.
