import { defineConfig } from 'vitest/config';

// Relative base so the static build runs from any folder (jam rule: index.html at the build root, works offline).
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The sim sweeps take seconds, and a CI runner can take 1.5× as long as a dev machine or more: vitest's 5 s
    // default timed out the Pages build. Tests that take longer still set their own timeout.
    testTimeout: 20_000,
  },
});
