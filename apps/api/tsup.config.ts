import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  // The workspace packages ship TypeScript source, so it must be bundled into the build.
  noExternal: [
    '@travel-emissions/contracts',
    '@travel-emissions/methodology-sdk',
  ],
});
