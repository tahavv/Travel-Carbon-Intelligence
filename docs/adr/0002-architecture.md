# ADR 0002: Core architecture decisions

Status: Accepted (Phase 0, T009)

## Decisions

1. **Hybrid stack.** NestJS/TypeScript for the public API, orchestration and MCP adapter. Python for
   document parsing and AI-assisted extraction. Neither takes the other's role (constitution I).
2. **Deterministic calculation engine.** Numbers come from reviewed per-methodology code applied to
   approved registry data. No LLM and no generic formula evaluator in the calculation path
   (constitution II).
3. **Git-versioned registry.** Approved methodology releases are immutable YAML/JSON packages,
   reviewed by pull request; PostgreSQL mirrors their metadata (research R-04).
4. **Modular monolith plus one worker.** Split further only on operational evidence.
5. **Database tooling.** Plain SQL migrations via `node-pg-migrate` and a thin typed `pg` access
   layer in `apps/api/src/common/db/`. This simplifies research R-03 (which preferred Drizzle) because
   no tables exist yet; a typed query builder can be adopted when the first tables land without
   changing the migrations. Migrations live in one directory, `apps/api/migrations/`.
6. **Local object storage.** SeaweedFS (S3-compatible, unauthenticated, dev only) in Docker
   Compose. `minio/minio` images are no longer pullable from Docker Hub. Production storage is
   still open (PRD section 11).

## Consequences

Later tasks that name per-module migration folders (`T026a`, `T038`, `T115`) use
`apps/api/migrations/` instead.
