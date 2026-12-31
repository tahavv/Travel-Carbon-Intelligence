import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  // The contracts package ships TypeScript source, so it must be bundled into the build.
  noExternal: ['@travel-emissions/contracts'],
});
