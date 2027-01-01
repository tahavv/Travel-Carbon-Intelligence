import { defineConfig } from 'vitest/config';

// Persistence, API-key auth and (effectively) rate limiting are on by default; tests turn them off unless they test them.
export default defineConfig({
  test: {
    env: {
      CALCULATION_RECORDS: 'off',
      API_AUTH: 'off',
      LOG_REQUESTS: 'off',
      RATE_LIMIT_PER_MIN: '100000',
    },
  },
});
