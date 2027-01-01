import { defineConfig } from 'vitest/config';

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
