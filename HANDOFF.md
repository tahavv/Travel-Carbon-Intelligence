# Handoff: Travel Emissions Intelligence API

State at 2027-01-01, `main` after commit `2200d11` (Phase 10). Everything below was checked against the real code and a real local run unless marked **NOT VERIFIED**.

---

## 1. What this is

An API that calculates flight CO2e emissions from **published methodologies** (DEFRA 2026, ADEME Base Carbone V23.6), with a full audit trail, and a separate **AI-assisted pipeline** that reads methodology documents (PDF/Excel) and proposes draft factors for review.

Three rules govern everything (from `.specify/memory/constitution.md`, v2.0.0):

1. **Calculations are deterministic.** No LLM is ever in the calculation path (a test enforces it: `apps/api/test/no-llm-in-calc-path.spec.ts`).
2. **Never invent a factor or rule.** Every factor in the registry points to a source cell/row. If evidence is missing, stop and ask.
3. **Approval is a separate recorded step.** An approver (human **or** AI under the owner's delegation) signs a release. The extraction worker can never publish.

Only `approved` releases are calculated. `deprecated` and `withdrawn` releases are never recomputed; their old results stay readable.

---

## 2. What exists (by phase)

| Phase    | Content                                                                                                                                       | Status                                                                   |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1–3      | Monorepo, contracts (Zod), registry schema + linter, airports reference data, `/health`, `/ready`, `/v1/airports/search`, `/v1/methodologies` | done                                                                     |
| 4        | DEFRA + ADEME registry releases, approved                                                                                                     | done                                                                     |
| 5        | `POST /v1/calculations`: dispatcher, calculators, multi-item, aggregation, audit trace                                                        | done (T069 idempotency deferred, see ADR 0003)                           |
| 6        | Google TIM provider adapter (retry, error mapping, provenance)                                                                                | done, **never called live** (no key)                                     |
| 7        | Python worker: PDF/XLSX parsers, source-located blocks                                                                                        | done (Docling and Tesseract paths never run)                             |
| 8        | LLM extraction, validation, cross-check, draft package, review endpoints, approval gate                                                       | done, **live LLM run not verified after the last fixes**                 |
| 9        | Persistent `calculation_records` (append-only), GET by id, replay, audit export, license guard                                                | done                                                                     |
| 10       | API keys, rate limits, tenant boundary, upload checks, logs, metrics, provider health, ops docs                                               | done                                                                     |
| 11       | MCP server (`apps/mcp`), TS SDK (`packages/sdk`), generated methodology docs (`docs/methodologies`), developer quickstart                     | done                                                                     |
| Final    | Scenarios S1-S13 run, release checklists, constitution check, SC-001..012 (`specs/001-travel-emissions-mvp/validation-report.md`)             | done. SC-002 not verifiable (no published worked example), SC-012 partly |
| Deferred | T069 idempotency (decision recorded in ADR 0003; nothing implemented)                                                                         | deferred by decision                                                     |

Task list with notes on what is unverified: `specs/001-travel-emissions-mvp/tasks.md`.

---

## 3. Repository map

```
apps/api/                 NestJS API (TypeScript)
  src/calculations/       POST /v1/calculations, GET /:id, GET /:id/replay, record repository
  src/methodologies/      registry loader, dispatcher, release guard, flight/defra + flight/ademe calculators
  src/providers/          Google TIM adapter, retry, error map, provider health
  src/reference-data/     airports import + resolver + distance
  src/review/             /internal/*: sources, extractions, releases (review/approve/publish), metrics, uploads
  src/audit/              audit trace, audit export, redistribution (license) guard
  src/common/             errors, auth guard, API keys CLI, rate limit, logging, metrics, config check
  migrations/             SQL migrations (node-pg-migrate)
  test/                   vitest specs (see section 7)
packages/contracts/       Zod schemas = the API contract (request, response, errors)
packages/methodology-sdk/ registry validation/hashing/lock tooling (`lint:registry`)
packages/test-fixtures/   golden test cases (DERIVED, synthetic airports)
registry/                 approved methodology releases (YAML) + PUBLISHED.lock.json (hashes)
sources/manifests/        one YAML per source document; originals in object storage / gitignored sources/files/
reference-data/airports/  OurAirports data + manifest
workers/methodology-extractor/  Python worker (parsers, LLM extraction, validation, drafts)
docs/                     PRD, ARCHITECTURE, ADRs 0001–0006, ops docs, review procedure
specs/001-travel-emissions-mvp/ spec, plan, tasks, data model, contracts, research
infra/                    production env example (no secrets, no deploy manifest yet)
dontTouch.md              YOUR private note. Gitignored. Never touched or committed.
```

Published methodologies:

| id               | Release | Licence      | Notes                                                                                                |
| ---------------- | ------- | ------------ | ---------------------------------------------------------------------------------------------------- |
| `defra`          | `2026`  | OGL-UK-3.0   | 14 factors, without radiative forcing, kgCO2e/passenger.km, TTW, haul by UK-relative territory rules |
| `ademe`          | `V23.6` | approved     | 17 factors "without contrails", seat band + distance band + propulsion, non-CO2 treatment `unknown`  |
| `tim` (provider) | n/a     | CC BY-SA 4.0 | Google Travel Impact Model, needs `TIM_API_KEY`, results are **not stored**                          |

Decisions and evidence: `registry/flight/DECISIONS.md`, `registry/flight/{defra,ademe}/SELECTION.md` and `RULES.md`.

---

## 4. Run it from zero

Prerequisites: Node 22+, pnpm 10 (`corepack enable`), Docker with Compose, Python 3.12+ (worker only).

```bash
pnpm install
cp .env.example .env          # then edit, see below
pnpm db:up                    # Postgres (host port 5433) + SeaweedFS S3 (port 8333)
pnpm db:migrate               # applies 5 migrations
```

### 4.1 `.env` values you must set

| Variable                                   | Needed for             | Note                                                                  |
| ------------------------------------------ | ---------------------- | --------------------------------------------------------------------- |
| `DATABASE_URL`                             | everything             | default placeholder in `.env.example` works with `db:up`              |
| `INTERNAL_API_TOKEN`                       | `/internal/*`          | at least 32 random characters. Unset = every internal call is refused |
| `TIM_API_KEY`                              | TIM provider only      | optional. Without it methodology `tim` returns `PROVIDER_UNAVAILABLE` |
| `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` | worker extraction only | see section 8                                                         |

The API, `registry:sync`, `keys` and `airports:import` all load the repo-root `.env` themselves (real environment variables win). Never commit `.env`. Never paste keys into chat or logs. **Rotate your `TIM_API_KEY`**: it was printed once in a local test log in this session.

### 4.2 One-time data loading

```bash
# airports (public domain). Skip if reference-data/airports/data/airports.csv exists
pnpm airports:import reference-data/airports/data/airports.csv

# mirror Git registry releases into the database (needed for records + review)
pnpm registry:sync
```

Without the airports import `/ready` returns 503 and calculations fail with `REFERENCE_DATA_NOT_FOUND`.
Without `registry:sync` a successful calculation fails with 500 ("release is not in the database"), because every result must be recordable.

### 4.3 Create an API key, start the API

```bash
pnpm --filter @travel-emissions/api keys create my-client       # prints the key ONCE: copy it
pnpm --filter @travel-emissions/api keys revoke <first 12 chars of key>   # later, to revoke

export INTERNAL_API_TOKEN=<your 32+ char token>   # if not in .env
pnpm dev                                           # http://localhost:3000
```

Shortcut for local development only: `API_AUTH=off` in `.env` skips key checks. `CALCULATION_RECORDS=off` skips persistence (no database needed for calculations). The production start check refuses both.

### 4.4 Try it

```bash
KEY=tci_...   # your key

curl localhost:3000/ready                                   # {"status":"ready",...}
curl -H "Authorization: Bearer $KEY" "localhost:3000/v1/airports/search?q=CDG"
curl -H "Authorization: Bearer $KEY" localhost:3000/v1/methodologies

curl -H "Authorization: Bearer $KEY" -H 'content-type: application/json' \
  localhost:3000/v1/calculations -d '{
    "options": {"carbon_unit": "kg", "include_audit": true},
    "items": [
      {"id":"f1","type":"flight","methodology":{"id":"defra"},
       "legs":[{"origin":"CDG","destination":"JFK"}],"passengers":2,"cabin_class":"economy"},
      {"id":"f2","type":"flight","methodology":{"id":"ademe"},
       "legs":[{"origin":"CDG","destination":"NCE","seat_band":"101-220"}],"passengers":1}
    ]}'
```

Result from a real run on this machine: CDG-JFK, 2 passengers, DEFRA 2026, economy = **752.49 kg CO2e** (distance 5834 km). CDG-NCE ADEME = 86.06 kg CO2e. Total is `partial` because the two results use different boundaries and the ADEME one has an `unknown` boundary: the API refuses to add them. That is by design.

Then read it back and replay it (same key only; another client gets 404):

```bash
curl -H "Authorization: Bearer $KEY" localhost:3000/v1/calculations/<calculation_id>
curl -H "Authorization: Bearer $KEY" "localhost:3000/v1/calculations/<calculation_id>?include_audit=true"
curl -H "Authorization: Bearer $KEY" localhost:3000/v1/calculations/<calculation_id>/replay
```

Interactive docs: `http://localhost:3000/docs` (disabled when `NODE_ENV=production`), raw spec `/openapi.json`.

### 4.4b Compare methodologies on one route

```bash
API_KEY=tci_... node scripts/compare.mjs CDG JFK 1        # add --json for machine output; API_URL to change host
```

One API call, one row per variant (DEFRA cabin classes, ADEME seat bands), with kg, kg per passenger, distance and boundary. Combinations a methodology cannot do are shown as `unsupported` with the reason (for example ADEME has no small-aircraft factor above 5000 km). Differences are expected: the methodologies use different boundaries, so read the table as a range, never a sum.

### 4.5 API behaviour to know

- A valid envelope always returns **200**. Each item has its own `status`: `success`, `unsupported`, `unavailable`, `failed`. An invalid item fails only itself (`INVALID_INPUT`); a malformed envelope is a 400.
- **No methodology given = request rejected for that item.** Omit `version` and the newest _approved_ release effective on the travel date is used, and an assumption says so. There is never a fallback to another methodology.
- Emissions appear only on `success`. A total is a sum only when unit, gas basis, lifecycle scope and non-CO2 treatment are identical and none is `unknown`.
- Errors: `{code, message, details?}`. Codes: `INVALID_INPUT, UNKNOWN_ACTIVITY_TYPE, UNKNOWN_METHODOLOGY, METHODOLOGY_VERSION_NOT_FOUND, METHODOLOGY_NOT_APPROVED, UNSUPPORTED_INPUT_COMBINATION, REFERENCE_DATA_NOT_FOUND, PROVIDER_UNAVAILABLE, CALCULATION_FAILED, UNAUTHORIZED, RATE_LIMITED, NOT_FOUND, STATE_CONFLICT, INTERNAL_ERROR`.
- Limits: 100 items per request, 120 requests/min per key (default), 20 failed-key attempts/min per IP, 60/min on `/internal/*`.

---

## 5. Internal endpoints (review workflow)

All need header `x-internal-token: $INTERNAL_API_TOKEN`. Never expose them publicly.

| Endpoint                                    | Purpose                                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST /internal/sources`                    | register a source file (base64, validated type/size), stores the original, returns checksum                                     |
| `POST /internal/extractions`                | queue an extraction run for a source                                                                                            |
| `GET /internal/extractions/:id`             | run status/result                                                                                                               |
| `POST /internal/releases/:id/submit-review` | draft to review                                                                                                                 |
| `POST /internal/releases/:id/decisions`     | record an approve/reject decision (reviewer name, human or AI, checklist)                                                       |
| `POST /internal/releases/:id/publish`       | record approved state (needs a standing approve decision, `ci_status: passed`, licence approved/restricted)                     |
| `GET /internal/metrics`                     | Prometheus text: requests, latency, calculation items by methodology/status/error, provider failures, extraction runs by status |
| `GET /internal/providers/health`            | per-provider last success/failure, consecutive failures                                                                         |

The full human/AI approval procedure and checklist: `docs/review-procedure.md`. Git is the source of truth for releases; the database mirrors them via `registry:sync`.

### 5.1 Admin pipeline console (spec 003)

A web console for the same workflow: upload a source, start/cancel/retry/rerun a run, watch the 7 stages and live logs, see the model requests and responses (redacted), decide each value, publish a release, change settings. It calls the `/internal/*` endpoints above; every endpoint now accepts the internal token (scripts, delegated AI) **or** an admin session cookie.

```bash
# .env: ADMIN_CONSOLE=on  EXTRACTION_MODELS=a,b  EXTRACTION_PROMPT_VERSIONS=v1,v2   (allow-lists the console can offer)
pnpm db:migrate                                   # migrations 1000000000010-11 (admin auth, stages, logs, decisions, settings)
pnpm --filter @travel-emissions/api run admin -- create --email you@example.test --name "Your Name"   # password from stdin
pnpm --filter @travel-emissions/admin build       # then pnpm dev: console at http://localhost:3000/admin
cd workers/methodology-extractor && PYTHONPATH=src .venv/Scripts/python -m ingestion.cli loop          # polling worker
```

- Console dev server with hot reload: `pnpm --filter @travel-emissions/admin dev` (proxies `/internal` and `/admin/auth` to :3000).
- Disable an admin: `... run admin -- disable --email ...` (sessions are revoked at once).
- Every mutation writes `admin_audit_log` in the same transaction; read it at `GET /internal/audit` or on the console pages.
- A value decision can only accept, reject or mark unknown: there is no replacement-value field. A release `approve` decision is refused (409) while the referenced run still has undecided values.
- Known limitation (unchanged): `publish` trusts the caller's `ci_status`; the console shows it as an explicit "CI passed" attestation checkbox.
- Evidence and decisions for this milestone: `specs/003-admin-pipeline-console/proofs/`.

---

## 6. How a new methodology gets in (the workflow)

1. Register the source (`/internal/sources`) and record its licence.
2. Run the Python worker on it to get a **draft** (section 8). It cites page/sheet/row for every value and never publishes.
3. Review every value against the source cell, fill `SELECTION.md` / `RULES.md`, write the release YAML as `status: draft`.
4. `pnpm lint:registry` + golden tests pass.
5. Approver (you, or AI under your delegation) completes the checklist, sets `status: approved`, runs `cd packages/methodology-sdk && pnpm exec tsx src/cli.ts lock`, commits (lock entry = immutability).
6. `pnpm registry:sync`. Corrections after publication are a **new release**, never an edit.

A calculator (code) is still required for a new methodology family: add it under `apps/api/src/methodologies/implementations/`. The registry holds data only; formulas live in reviewed code.

---

## 7. How to test correctly

### 7.1 Everything at once

```bash
# Postgres must be up and migrated, or 10 DB tests are SKIPPED (not failed)
export DATABASE_URL=...   # same as .env, without sourcing the whole .env
pnpm check
```

`pnpm check` = prettier, eslint, registry lint, typecheck, all tests, build. Last result: **18 contracts + 10 SDK + 139 API tests passed** with the database; without `DATABASE_URL` the DB-backed tests skip.

**Important gotcha:** do not `source .env` into the shell before running tests. It exports `TIM_API_KEY` and LLM keys, which changes test behaviour (a TIM test expects no key) and can print the key in output. Export only `DATABASE_URL`, or run `unset TIM_API_KEY LLM_API_KEY LLM_CROSSCHECK_API_KEY` first.

### 7.2 What each suite proves

| File (`apps/api/test/`)                                             | Proves                                                                                                     |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `golden.spec.ts`                                                    | calculators match independently computed values for each cited factor                                      |
| `flight-first-method.spec.ts`                                       | first-method rules (haul, class fallback, uplift)                                                          |
| `unsupported-input.spec.ts`                                         | unsupported input returns a clear error, never a number                                                    |
| `calculations.e2e.spec.ts`                                          | HTTP contract, multi-item, aggregation, pinned vs unpinned                                                 |
| `no-llm-in-calc-path.spec.ts`                                       | calculation code imports no LLM                                                                            |
| `tim-provider.spec.ts`                                              | provider retry, timeout, error mapping, no key = unavailable                                               |
| `records.spec.ts` (DB)                                              | persistence, GET, replay, immutability triggers, provider results not stored, audit export + license guard |
| `access.spec.ts` (DB)                                               | API keys, revoke/disable, hash-only storage, tenant boundary, rate limits                                  |
| `ops.spec.ts`                                                       | upload validation, production config check, logging (no secrets), metrics, provider health                 |
| `review.spec.ts` (DB)                                               | internal auth, source registration, approval gate                                                          |
| `registry.spec.ts`, `airports.spec.ts`, `envelope.contract.spec.ts` | registry loading/immutability, airport search/distance, contract shapes                                    |

`packages/contracts` (18) and `packages/methodology-sdk` (10) have their own tests.

Caveat: the golden fixtures use **synthetic airports on the equator** and are labelled DERIVED. They prove arithmetic and lookup, not real routes. Real-route sanity check: use section 4.4 and compare with an independent great-circle calculator.

Test config (`apps/api/vitest.config.ts`) turns persistence, auth and logging off by default; the specs that test them switch them on.

### 7.3 Python worker tests

```bash
cd workers/methodology-extractor
python -m venv .venv && .venv/Scripts/pip install -e ".[dev]"      # Windows; use .venv/bin on Linux/macOS
.venv/Scripts/python -m pytest -q          # 32 passed (last run)
```

Tests with a mocked model cover the full flow (parse, extract, validate, cross-check, draft, review gate). They do **not** call a real LLM. Some use Postgres if `DATABASE_URL` is set.

### 7.4 Manual checks worth doing once

- Revoke a key, retry the call: must be 401.
- `UPDATE calculation_records SET status='failed'` in psql: must raise "append-only".
- Stop Postgres, call `/ready`: 503. Calculations: 500 (by design, an unrecorded number is not served).

---

## 8. The Python worker (AI extraction)

It parses a source (`pdfplumber`, `openpyxl`), asks an LLM to propose factor candidates, then **validates**: every value must appear in the cited block; unit, ranges, conflicts and (optionally) a second model's agreement are checked. Output is always `status: draft` plus a review report. It can never publish.

```bash
cd workers/methodology-extractor
export PYTHONPATH=src            # needed: the package metadata does not list every module
# config, either in env or .env loaded by you:
#   LLM_PROVIDER=gemini|anthropic|openai   LLM_API_KEY=...   LLM_MODEL=...
#   (openai = any OpenAI-compatible server via LLM_BASE_URL; gemini needs no LLM_BASE_URL)
#   optional second model: LLM_CROSSCHECK_PROVIDER / _API_KEY / _MODEL
.venv/Scripts/python -m ingestion.cli extract path/to/file.xlsx --source-id defra-2026-full-set --publisher DEFRA --title "..." --out out
.venv/Scripts/python -m ingestion.cli once     # takes one queued run from Postgres, fetches the file from object storage
# accuracy check against the gold set (live model):
PYTHONPATH=src:. .venv/Scripts/python tests/eval/run_eval.py
```

Limits: sources over 400 blocks are refused (no segmentation stage yet). The cross-check currently defaults to the same model, so it is not independent unless you configure `LLM_CROSSCHECK_*` with a different one.

---

### 8.1 See what the worker does, step by step

**A. Without any LLM key (parser only).** Shows exactly the text the model would receive:

```bash
cd workers/methodology-extractor
export PYTHONPATH=src                      # PowerShell: $env:PYTHONPATH="src"
# full-set.xlsx has far more than 400 blocks and is refused, so cut the DEFRA air rows (same row numbers, citations stay valid):
.venv/Scripts/python -m ingestion.cli excerpt ../../sources/files/defra-2026/full-set.xlsx --sheet "Business travel- air" --rows 20-36 --out defra-air-excerpt.xlsx
.venv/Scripts/python -m ingestion.cli blocks defra-air-excerpt.xlsx
```

Output is `[0] ...`, `[1] ...` lines, one per spreadsheet row (PDF: one per text/table block). Every candidate the model proposes must cite these block numbers, and its value must literally appear in the cited block.

**B. Full flow with a mocked model (no key, no network).**

```bash
.venv/Scripts/python -m pytest tests/test_llm_flow.py -v -s
```

It runs file, parse, extract, validate, cross-check, draft package, CLI and (with `DATABASE_URL`) the Postgres queue, using a scripted fake model. It proves the plumbing and the gates, not real model accuracy.

**C. Real model, from a local file (no database).** Needs the LLM settings from section 8:

```bash
.venv/Scripts/python -m ingestion.cli extract defra-air-excerpt.xlsx --source-id defra-2026-full-set --publisher "UK DESNZ/DEFRA" --title "DEFRA 2026 air excerpt" --out out
```

Look at `out/report.md` (human review report: candidates, validation flags, blockers) and `out/draft.json` (draft package, always `status: draft`). The last line printed is `provider/model: N candidates, M blockers`. Blockers (missing unit, value not found in the cited block, conflicts, cross-check disagreement) must be resolved by a reviewer before anything is approved.

**D. Real model, through the queue (what production would do).** Terminal 1: API running (`pnpm dev`, `INTERNAL_API_TOKEN` set in `.env`). Terminal 2:

```bash
# 1. register the file and queue a run (reads INTERNAL_API_TOKEN from .env)
node scripts/register-source.mjs workers/methodology-extractor/defra-air-excerpt.xlsx --publisher "UK DESNZ/DEFRA" --title "DEFRA 2026 air excerpt" --type xlsx --queue
# 2. the worker takes ONE queued run, fetches the original from object storage, runs the pipeline
cd workers/methodology-extractor && PYTHONPATH=src .venv/Scripts/python -m ingestion.cli once     # needs DATABASE_URL + LLM_* env
# 3. see the result (status goes queued -> running -> review or failed)
curl -H "x-internal-token: $INTERNAL_API_TOKEN" localhost:3000/internal/extractions/<run id>
curl localhost:8333/source-documents/extractions/<run id>/report.md     # artifacts in local object storage (no auth locally)
curl localhost:8333/source-documents/extractions/<run id>/draft.json
```

Run `once` again for each further queued run (`queue empty` when none). A run ends only in `review` or `failed`, never `approved`. Without `LLM_*` set, `once` exits with code 2 and a clear message and **leaves the run queued**. Note: one queued test run (DEFRA air excerpt, from this handoff session) is waiting in the dev database; the first `once` with a key will process it.

### 8.2 Test the normal flow end to end (object storage, database, worker), and inspect everything

This is the production path: a source already sitting in the Docker object storage is read by the worker, run through the whole pipeline, and the results land back in storage and in Postgres. It was run for real on this machine (with the stub model below): the run ended in `review` with 28 candidates and 0 validation flags.

**Prerequisites:** `pnpm db:up`, `pnpm db:migrate`, API running (`pnpm dev`) with `INTERNAL_API_TOKEN` in `.env`, and a model: either real (`LLM_*`) or the stub.

**Step 0, choose the model.**

Real model: set `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` (and optionally `LLM_CROSSCHECK_*`).

Stub model (no key, no quota; **not a model**: it copies printed numbers from DEFRA-shaped rows, so it proves the plumbing, the gates and the inspection tools, never extraction quality):

```bash
node scripts/stub-llm-server.mjs 11500        # terminal A, leave running
export LLM_PROVIDER=openai LLM_BASE_URL=http://localhost:11500/v1 LLM_MODEL=stub
export LLM_CROSSCHECK_PROVIDER=openai LLM_CROSSCHECK_BASE_URL=http://localhost:11500/v1 LLM_CROSSCHECK_MODEL=stub2   # optional
```

**Step 1, switch on the LLM trace** (see 8.3): `export LLM_TRACE_DIR=./llm-trace`

**Step 2, see which documents are in object storage.**

```bash
curl -s "localhost:8333/source-documents?list-type=2" | grep -o "<Key>[^<]*</Key>"      # every object (XML list)
curl -s localhost:8333/source-documents/defra/2026/ghg-conversion-factors-2026-full-set.xlsx -o /tmp/full-set.xlsx   # download one
```

Today the bucket holds the DEFRA and ADEME originals (`defra/2026/...`, `ademe/v23.6/...`, `datahub/...`, `ourairports/...`), plus anything registered through the API under `<sha256>/<filename>`. The local storage has no login. SeaweedFS also has a web UI on its filer port only if you publish it; this compose file publishes only the S3 port 8333, so use the list above.

The worker only processes sources that are **registered** in the database (`source_documents`, with a checksum that it re-verifies after download). Those bulk originals under `defra/`, `ademe/` are reference copies, not registered sources. To run one, register a file (this uploads it to `<sha256>/<filename>` and records it):

```bash
# DEFRA full set is too big for one run (400 block limit), so cut the air rows first (section 8.1 A):
node scripts/register-source.mjs workers/methodology-extractor/defra-air-excerpt.xlsx --publisher "UK DESNZ/DEFRA" --title "DEFRA 2026 air excerpt" --type xlsx --queue
```

`--queue` creates an extraction run with status `queued`. Registering the same bytes again returns the same source ("already registered") and only queues another run.

**Step 3, run the worker once** (needs `DATABASE_URL`, the model variables, and `PYTHONPATH=src`):

```bash
cd workers/methodology-extractor
PYTHONPATH=src .venv/Scripts/python -m ingestion.cli once
# "processed one run"  |  "queue empty"  |  "LLM error: ..." (exit 2, run stays queued)
```

What it does, in order: claim one queued run (`SKIP LOCKED`), read the source row, download the original from object storage, check its SHA-256 equals the recorded one, parse to blocks, call the model, validate (value must appear in the cited block, complete unit, ranges, conflicts), call the second model if configured, build the draft package, write `draft.json` and `report.md` back to storage, set the run to `review` or `failed`. It never sets `approved`.

**Step 4, inspect the result.**

| What                                        | How                                                                                                                                                                                                                                             |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run status, model, prompt, flags            | `curl -H "x-internal-token: $INTERNAL_API_TOKEN" localhost:3000/internal/extractions/<run id>` (fields: `status`, `model_provider`, `model_name`, `prompt_version`, `parser_version`, `validation_flags`, `error_summary`, `output_object_key`) |
| Same in SQL                                 | `docker compose exec postgres psql -U travel -d travel_emissions -c "select id,status,model_name,prompt_version,error_summary,completed_at from extraction_runs order by created_at desc limit 5;"`                                             |
| Human report                                | `curl localhost:8333/source-documents/extractions/<run id>/report.md`                                                                                                                                                                           |
| Draft package and candidates with citations | `curl localhost:8333/source-documents/extractions/<run id>/draft.json` (`draft.candidates[].evidence` = sheet/page, row, exact excerpt; `package.status` is always `draft`)                                                                     |
| Registered sources                          | `docker compose exec postgres psql -U travel -d travel_emissions -c "select id,title,media_type,license_review_status,object_key from source_documents;"`                                                                                       |
| Queue                                       | same `extraction_runs` table: `queued`, `running`, `review`, `failed`                                                                                                                                                                           |

Blockers in the report must be resolved by a reviewer. A run with blockers still ends in `review` (so a human can read it) and carries "Blocking validation flags" in `error_summary`.

**Step 5, repeat.** Queue again (register with `--queue`) and re-run `once`. A failed run is visible with its error in `error_summary`; fix the cause (model config, source) and queue a new run. Runs are never edited or retried in place.

### 8.3 Inspect the LLM communications

Every call to a model can be written to disk. Set `LLM_TRACE_DIR=<directory>` for any worker command (`extract` or `once`). Per call you get two files:

```
001-primary-request.json      system prompt, user prompt (all numbered blocks), JSON schema, provider, model, time
001-primary-response.json     the parsed answer (or the error), seconds taken
002-crosscheck-request.json   same for the second model, if LLM_CROSSCHECK_* is set
002-crosscheck-response.json
```

```bash
python -c "import json;d=json.load(open('llm-trace/001-primary-request.json'));print(d['system']);print(d['user'][:1500])"   # what the model was told and shown
python -c "import json;d=json.load(open('llm-trace/001-primary-response.json'));print(d['seconds'],'s');print(json.dumps(d['response'],indent=1)[:1500])"   # what it answered
```

Read the request to check the model sees exactly the parser's blocks (same as `ingestion.cli blocks`), and the response to see what each candidate cites. Then compare with `draft.json`: a candidate that the validator blocked is in the response but flagged in the draft.

Privacy and safety: the trace never contains headers or API keys (tested). It does contain the full document text sent to the model, so keep the folder out of Git (add it to `.gitignore`) and treat it like the source itself. The trace folder is off by default. The prompts themselves are versioned files: `workers/methodology-extractor/src/extraction/prompts/v1.md`, `v2.md` (`PROMPT_VERSION` in `extract.py`); the run row records which one was used.

For live providers, the provider's own dashboard also shows the calls; the trace is the source of truth for what this code sent.

---

## 8b. Reset the database (and start clean)

Two levels. Both are **destructive**: read what is lost first.

**Lost in either reset:** all `calculation_records` (the append-only history), review decisions and extraction runs, registered sources, API keys and clients, loaded airports. Git files (registry, manifests, `sources/files/`) are not touched.

**Full reset (database and object storage), recommended:**

```bash
pnpm db:down                       # stops containers (data kept)
docker compose down -v             # same, and DELETES the postgres-data and object-data volumes
pnpm db:up                         # fresh empty Postgres + object storage
pnpm db:migrate                    # creates all tables (5 migrations)
pnpm airports:import reference-data/airports/data/airports.csv
pnpm registry:sync                 # mirrors the Git releases into the database
pnpm --filter @travel-emissions/api keys create my-client     # new API key, shown once
# sources are gone from the database and storage: register again when you need the worker
node scripts/register-source.mjs sources/files/defra-2026/full-set.xlsx --publisher "UK DESNZ/DEFRA" --title "DEFRA 2026 full set" --type xlsx
```

**Database only (keep object storage):**

```bash
docker compose exec postgres psql -U travel -d travel_emissions -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
pnpm db:migrate && pnpm airports:import reference-data/airports/data/airports.csv && pnpm registry:sync
```

(Use the `POSTGRES_USER`/`POSTGRES_DB` values from your `.env` if you changed them.) Records cannot be deleted row by row: the append-only trigger blocks it, which is why a reset drops the whole database. Never do this on production data.

Check it worked: `curl localhost:3000/ready` returns ready, and `pnpm check` with `DATABASE_URL` set passes.

**Not verified:** I did not run either reset on your database (it would have wiped your data). Each step after the reset (`migrate`, `airports:import`, `registry:sync`, `keys create`, `register-source`) was run and works individually. I did not confirm that the `source-documents` bucket is created automatically on a brand-new object storage volume; if `register-source` fails with an object storage error after a full reset, create the bucket in SeaweedFS first.

---

## 9. Security and operations in one page

- **Public API** `/v1/*`: API key (`Authorization: Bearer tci_...` or `x-api-key`), stored as SHA-256 hash only, revocable, per-key rate limit. `/health`, `/ready`, `/docs` are open. Details: `docs/adr/0006-auth.md`.
- **Internal** `/internal/*`: separate `INTERNAL_API_TOKEN`, rate limited, should also be network-restricted in production.
- **Records**: append-only (DB triggers block UPDATE/DELETE/TRUNCATE), kept indefinitely, no traveller identity. Rejected input is not stored verbatim. TIM results are not stored. Details: `docs/adr/0005-retention.md`.
- **Logs**: one JSON line per request (request id, client id, calculation id, error code). Headers, query and bodies are never logged.
- **Production**: set `NODE_ENV=production`; the API refuses to start without `DATABASE_URL`, a 32+ char `INTERNAL_API_TOKEN`, with `API_AUTH=off`, or `CALCULATION_RECORDS=off`. Behind a proxy set `TRUST_PROXY`. Example env: `infra/env/production.env.example`.
- **Backups/restore drill**: `docs/ops/backup-restore.md`.
- **Readiness verdict**: `docs/ops/readiness-review.md`.

---

## 10. Known limits and open items (read before relying on it)

**Not ready for public production.** Blockers B1–B6 in `docs/ops/readiness-review.md`:

1. Object storage client is an unsigned PUT: works only with the local SeaweedFS. Needs a SigV4 client for real S3.
2. **Live LLM extraction not verified** after the last fixes (prompt v2, cross-check by value cell, row blocks). The Gemini free-tier quota was exhausted (HTTP 429). To finish: wait for reset / enable billing / set another `LLM_MODEL`, then rerun the extract on the DEFRA excerpt, the `once` queue path and the gold-set eval, and record numbers in `docs/adr/0004-extraction-model.md` (still empty).
3. Google TIM never called live; its ShareAlike terms are unconfirmed (so results are not stored).
4. No hosting provider / TLS / network policy chosen.
5. No backup restore drill run.
6. GitHub Actions workflows (`ci.yml` incl. secret scan, `registry.yml`) never executed on GitHub.

Other limits:

- Rate limits and metrics are in process memory (reset on restart, multiply across instances).
- Idempotency keys deferred (ADR 0003): a retried POST creates a second record.
- Docling and Tesseract parsers were never run.
- Approvals (DEFRA, ADEME, ADRs 0005/0006, readiness review) were made by **Claude as delegated AI approver**, not by a human. The constitution allows it and the record says so. If you want a human sign-off, do it per `docs/review-procedure.md`.
- ADEME and DEFRA boundaries differ (see `docs/methodology-differences.md`): results are not interchangeable and the API does not mix them.
- Test pollution: `calculation_records` is append-only, so test rows remain in the dev database. The records test used to leave empty "rec-..." airport releases that made `/ready` fail; fixed in this handoff (they are deleted after the test, and the 11 stale rows were removed). If `/ready` ever says airports not ready, check `reference_data_releases` for a newest release with 0 airports.
- Repo hygiene: line endings warn (LF to CRLF) on Windows; harmless.

---

## 11. Suggested next steps

1. Rotate `TIM_API_KEY`.
2. When Gemini quota is back: run section 8 live checks, record results in ADR 0004.
3. Decide hosting, then: SigV4 storage, TLS, network policy, backup drill (closes B1, B4, B5).
4. Push to GitHub and make CI green (B6).
5. Phase 11 (MCP server sharing the same calculation service, generated methodology docs, quickstart), then the Final phase validation (T143–T146).

---

## 12. Command cheat sheet

```bash
pnpm install | pnpm db:up | pnpm db:migrate | pnpm db:down
pnpm airports:import <csv> | pnpm registry:sync
pnpm --filter @travel-emissions/api keys create <client> [limit/min]
pnpm --filter @travel-emissions/api keys revoke <prefix>
pnpm dev                       # API :3000
pnpm check                     # format, lint, registry lint, typecheck, tests, build
pnpm lint:registry             # registry schema/identity/hash checks only
cd packages/methodology-sdk && pnpm exec tsx src/cli.ts lock   # record hash after approving a release
```

Key docs: `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/adr/`, `docs/review-procedure.md`, `docs/methodology-differences.md`, `docs/providers/tim.md`, `docs/ops/`, `registry/flight/DECISIONS.md`, `specs/001-travel-emissions-mvp/`.
