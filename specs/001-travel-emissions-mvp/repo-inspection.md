# Repository Inspection (T001)

Date: 2026-12-31. Read-only inspection before any Phase 0 change.

## State found

| Area | Finding |
|---|---|
| Git | Not a repository at start; `git init -b main` run just before Phase 0. No commits. |
| Application code | None. No `package.json`, lockfile, workspace config, `src/`, or tests. |
| CI | None (`.github/` absent). |
| Docker | None (`docker-compose.yml`, Dockerfiles absent). |
| Env example / README | None. |
| Existing dirs | `.claude/` (skills), `.specify/` (Spec Kit), `docs/` (PRD, ARCHITECTURE, TASKS), `specs/001-travel-emissions-mvp/`, `dontTouch.md` (working note, left untouched). |
| Conventions | Greenfield; conventions come from `docs/ARCHITECTURE.md` and `plan.md`. |

## Toolchain on this machine

| Tool | Version |
|---|---|
| Node.js | v22.18.0 |
| pnpm | 10.34.10 |
| Python | 3.13.13 (plan targets 3.12; the worker is not started until Phase 7, decide then) |
| Docker | 29.4.0, daemon running |

## Consequences for Phase 0

- Everything is created new; nothing existing is overwritten.
- Workspace tooling (T003) is not yet configured, so it is created.
- There is no application until Phase 1 (NestJS skeleton, T010), so "start the minimal application" in the Phase 0 checkpoint is met by the documented local dependency stack plus working check scripts. See README.
