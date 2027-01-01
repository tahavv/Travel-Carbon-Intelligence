# Travel Emissions Intelligence API

Methodology-driven travel emissions calculations (flights first), with an AI-assisted, human-approved
methodology workflow. Numeric results come only from reviewed deterministic code and approved
registry data. An LLM never calculates or invents emissions.

Governing documents: [constitution](.specify/memory/constitution.md), [PRD](docs/PRD.md),
[architecture](docs/ARCHITECTURE.md), [feature spec and plan](specs/001-travel-emissions-mvp/).

## Prerequisites

- Node.js 22+ and pnpm 10 (`corepack enable` picks the pinned version)
- Docker with Compose
- Python 3.12+ (only from Phase 7, the document-processing worker)

## Setup

```bash
pnpm install
cp .env.example .env      # local placeholders only; never commit .env
pnpm db:up                # PostgreSQL + S3-compatible object storage (waits until healthy)
pnpm db:migrate           # applies SQL migrations
```

The API needs an airport reference release to report ready. Download and import OurAirports once
(public domain; see [reference-data/airports/README.md](reference-data/airports/README.md)):

```bash
curl -L https://davidmegginson.github.io/ourairports-data/airports.csv -o reference-data/airports/data/airports.csv
pnpm airports:import reference-data/airports/data/airports.csv
```

PostgreSQL is published on host port **5433** (not 5432) so it does not collide with a local
Postgres install. Change `POSTGRES_PORT` and `DATABASE_URL` in `.env` if you need another port.
The local object storage is unauthenticated and for development only.

## Checks

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm check                # all of the above
```

Scripts delegate to workspace packages, so they pass on a package with no work to do and grow as
packages appear. CI (`.github/workflows/ci.yml`) runs the same checks.

## Running

```bash
pnpm dev                  # API on http://localhost:3000 (PORT to change)
```

- `GET /health`, `GET /ready` (ready needs the database and a loaded airport release)
- `GET /v1/airports/search?q=`, `GET /v1/methodologies`
- `GET /docs` (interactive reference) and `GET /openapi.json`, generated from the Zod contracts in
  `packages/contracts`. In development both list `/internal/*` too and prefill `DEV_API_KEY` /
  `DEV_INTERNAL_TOKEN` from `.env`. In production they are off unless `API_DOCS=on`, then locked:
  public endpoints only, same origin, nothing prefilled or stored; startup refuses `DEV_*`
  ([specs/002-api-sandbox-auth](specs/002-api-sandbox-auth/quickstart.md))
- `POST /v1/calculations` validates the envelope, then calculates each item independently (200 with per-item status; failed or unsupported items stay in the response).
  No calculation service exists until Phase 5 (T060); the API never returns a fake result.

Production-style run: `pnpm build` then `NODE_ENV=production node apps/api/dist/main.js`.

## Project boundaries

- Scope: travel first (flights), data models extensible to other activities.
- API in TypeScript/NestJS; AI extraction and document processing in Python.
- No emission factor, formula, boundary or license is ever invented. If evidence is missing, stop
  and ask. See the constitution.
- Task list: [specs/001-travel-emissions-mvp/tasks.md](specs/001-travel-emissions-mvp/tasks.md).
