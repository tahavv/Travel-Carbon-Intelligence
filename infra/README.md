# infra

- `compose/`: local development dependencies (see the root `docker-compose.yml`).
- `env/production.env.example`: production environment variable names and safe defaults, no secrets.

The API refuses to start with `NODE_ENV=production` when `assertProductionConfig` finds a missing secret or an unsafe switch (`apps/api/src/common/config.ts`). No hosting provider is chosen yet (research open item 4), so there is no deployment manifest.
