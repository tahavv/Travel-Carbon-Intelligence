import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Served by the API at /admin (same origin); in dev the API runs on :3000.
export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    proxy: {
      '/internal': 'http://localhost:3000',
      '/admin/auth': 'http://localhost:3000',
    },
  },
  test: { environment: 'jsdom', include: ['src/test/**/*.test.tsx'] },
});
