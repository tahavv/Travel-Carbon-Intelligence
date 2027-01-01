# Research: API Sandbox Access Control

No [NEEDS CLARIFICATION] in spec. Decisions below come from the spec, PRD, ADR 0006 and
constitution Principle VIII (no sub-agent needed: nothing ambiguous; constitution + spec are the sole authority).

| # | Decision | Rationale | Rejected |
|---|----------|-----------|----------|
| R1 | Production reference is opt-in via `API_DOCS=on`; default off (FR-001). Dev (`NODE_ENV!=production`) always on. | Spec: "disabled unless explicitly enabled". | Reuse `NODE_ENV` only: cannot enable in prod. |
| R2 | Request auth needs no new code: `ApiAccessGuard` is global and path-based, so calls from the reference are ordinary `/v1/*` requests (FR-003). Proven by tests, not by new logic. | Least code; reference cannot grant anything. | Reference-specific key/proxy: would imply credentials. |
| R3 | Locked Scalar config in production: `persistAuth:false`, `hideClientButton:true`, `isEditable:false`, `hideDownloadButton:true`, `telemetry:false`, no `proxyUrl`, inline `content` only (no URL/sources), OpenAPI `servers:[{url:'/'}]` (same origin). No credentials in config. | FR-004/005/003. Config is serialised into the HTML, so tests assert on the HTML. | Custom HTML page: more code to maintain. |
| R4 | Dev: `persistAuth:true`; prefill from `DEV_API_KEY` / `DEV_INTERNAL_TOKEN` via Scalar `authentication.securitySchemes`. Read at `configureApp` time, only in dev mode. Empty = unset. | FR-006; edge case "empty treated as unset". | Reusing `INTERNAL_API_TOKEN` for prefill: would leak a prod-capable secret into HTML whenever set; dedicated names let the production check refuse them. |
| R5 | `buildOpenApi({internal})`. Public document (`internal:false`, the default) is what is served in production: today's paths plus `servers:[{url:'/'}]` and the `apiKey` bearer scheme. Dev adds `/internal/*` paths with `x-internal-token` security. | FR-002/FR-007 + SC-002: an internal endpoint must be callable from the dev reference; today's document lists none, so they are added for dev only. Internal request bodies are documented loosely (free-form object) to avoid duplicating controller schemas. | Generating internal paths from Nest metadata: larger, out of scope. |
| R6 | `assertProductionConfig` refuses non-empty `DEV_API_KEY`/`DEV_INTERNAL_TOKEN`, naming the variable only (FR-008/009). Existing test-style `env` param reused. | SC-004; runs before `NestFactory.create`, so before traffic. | - |
| R7 | `API_DOCS=off`/unset in production: `/docs` and `/openapi.json` not registered, so Nest returns 404 (spec US3 scenario 2). | Already how `docs:false` behaves. | - |
| R8 | No DB change; migration numbers 1000000000005-09 unused. | Nothing persisted. | - |
| R9 | Dev credentials are embedded in the `/docs` HTML in dev only. Accepted: dev mode, local `.env`, never in prod (R6). Documented in quickstart. | Inherent to "already filled in". | - |
