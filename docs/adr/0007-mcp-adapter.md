# ADR 0007: MCP adapter

Status: **accepted (2027-01-01)**. Decided by the implementing agent from PRD section "AI agent invokes the same calculation capabilities through MCP" and constitution principles I, II, V.

- **Same service, no second implementation.** `apps/mcp` boots the API's Nest application context (no HTTP listener) and calls `CalculationsService.calculate` and `MethodologiesController.list`, the objects REST uses. MCP never calculates, reinterprets or defaults anything (PRD: "MCP does not independently calculate").
- **Same contracts.** Tool input is the REST envelope schema from `@travel-emissions/contracts`. A bad envelope gives an MCP error result with `INVALID_INPUT` (REST: 400). A bad item (for example a missing methodology) is a per-item `failed`/`INVALID_INPUT` inside the result, as in REST.
- **Two tools only:** `calculate_emissions`, `list_methodologies`. Discovery of release detail is part of the latter's result. No airports or review tools: out of MVP scope.
- **Transport: stdio** via the official `@modelcontextprotocol/sdk`. HTTP/SSE transport and per-agent API keys are not needed for a local agent and are deferred; a hosted MCP endpoint must add ADR 0006 key checks before it is exposed.
- **Records:** MCP calls are persisted like REST calls (same service) with no client id, unless `CALCULATION_RECORDS=off`.
- **Tests** live in `apps/mcp/test/mcp.spec.ts` (REST/MCP parity on the real registry; fixture airports).
