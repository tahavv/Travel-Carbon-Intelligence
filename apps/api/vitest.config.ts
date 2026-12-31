import { defineConfig } from 'vitest/config';

// Persistence is on by default (ADR 0005); tests turn it off unless they provide their own store.
export default defineConfig({ test: { env: { CALCULATION_RECORDS: 'off' } } });
