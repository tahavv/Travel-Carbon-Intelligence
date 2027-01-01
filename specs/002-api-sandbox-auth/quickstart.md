# Quickstart: API sandbox

Development (default): add to local `.env` (never commit):

```
DEV_API_KEY=tci_...          # from: pnpm --filter @travel-emissions/api keys create <client>
DEV_INTERNAL_TOKEN=...       # same value as INTERNAL_API_TOKEN
```

`pnpm dev`, open `http://localhost:3000/docs`: both credentials are filled; public and internal
endpoints are listed; typed values survive reloads.

Production: `NODE_ENV=production API_DOCS=on`. `/docs` + `/openapi.json` list public endpoints only,
target the serving origin, store/prefill nothing. Without `API_DOCS=on` both return 404.
Startup fails if `DEV_API_KEY` or `DEV_INTERNAL_TOKEN` is set and non-empty.

Verify: `pnpm --filter @travel-emissions/api test -- sandbox`; real-process proofs:
`node scripts/proof-sandbox.mjs` (writes `specs/002-api-sandbox-auth/proofs/`).
