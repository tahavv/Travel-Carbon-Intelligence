# infra

- `compose/`: local development dependencies (see the root `docker-compose.yml`).
- `env/production.env.example`: production environment variable names and safe defaults, no secrets.

The API refuses to start with `NODE_ENV=production` when `assertProductionConfig` finds a missing secret or an unsafe switch (`apps/api/src/common/config.ts`). No hosting provider is chosen yet (research open item 4), so there is no deployment manifest.

## Admin pipeline console (spec 003)

- **API image**: build the console first (`pnpm --filter @travel-emissions/admin build`) and copy `apps/admin/dist` into the image next to the API, at `apps/admin/dist` relative to the API's `apps/api`. Set `ADMIN_CONSOLE=on` to serve it at `/admin` (same origin as the API, so the session cookie needs no CORS).
- **Worker**: run `python -m ingestion.cli loop` (instead of the one-shot `once`). It heartbeats every 10 s into `worker_heartbeats`; the console shows "no worker" when the newest heartbeat is older than 30 s. Give it the same `DATABASE_URL`, `S3_*` and `LLM_*` variables as before.
- **First admin**: `pnpm --filter @travel-emissions/api run admin -- create --email ... --name ...` (run once against the production database; the password is read from stdin).
- Keep `/internal/*` and `/admin/*` on a private network or behind the operator's access control; only the public sandbox routes may be exposed (spec 002).
