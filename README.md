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
pnpm db:migrate           # applies SQL migrations (none exist yet)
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

There is no runnable API yet: the NestJS application skeleton arrives in Phase 1 (task T010). Until
then the runnable parts are the local dependency stack (`pnpm db:up`) and the checks above.
Stop the stack with `pnpm db:down`.

## Project boundaries

- Scope: travel first (flights), data models extensible to other activities.
- API in TypeScript/NestJS; AI extraction and document processing in Python.
- No emission factor, formula, boundary or license is ever invented. If evidence is missing, stop
  and ask. See the constitution.
- Task list: [specs/001-travel-emissions-mvp/tasks.md](specs/001-travel-emissions-mvp/tasks.md).
