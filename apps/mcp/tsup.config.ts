import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  noExternal: [
    '@travel-emissions/contracts',
    '@travel-emissions/methodology-sdk',
  ],
});
