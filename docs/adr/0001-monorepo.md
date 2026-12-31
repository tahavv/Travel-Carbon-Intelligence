# ADR 0001: Monorepo approach

Status: Accepted (Phase 0, T002)

## Context

`docs/ARCHITECTURE.md` §3 proposes a monorepo (`apps/`, `workers/`, `packages/`, `registry/`, ...). Repository inspection (`specs/001-travel-emissions-mvp/repo-inspection.md`) found a greenfield repository with no existing code or workspace.

## Decision

Adopt the proposed monorepo directly, with one adaptation: create directories only when their first task begins (as ARCHITECTURE §3 itself says). TypeScript packages live in a pnpm workspace (`apps/*`, `packages/*`). The Python worker under `workers/` is managed by its own Python tooling and is not a pnpm workspace member.

## Consequences

- No migration of existing code is needed.
- One CI workflow covers the TypeScript workspace now; Python checks are added in Phase 7.
- Root scripts delegate to workspace packages with `pnpm -r --if-present`, so they pass on an empty workspace and grow as packages appear.
