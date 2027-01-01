import { defineConfig } from 'vitest/config';

// Persistence, API-key auth and (effectively) rate limiting are on by default; tests turn them off unless they test them.
export default defineConfig({
  test: {
    // DB-backed specs share one Postgres (settings, heartbeats): run files one at a time.
    fileParallelism: false,
    env: {
      CALCULATION_RECORDS: 'off',
      API_AUTH: 'off',
      LOG_REQUESTS: 'off',
      RATE_LIMIT_PER_MIN: '100000',
      INTERNAL_RATE_LIMIT_PER_MIN: '100000',
    },
  },
});
