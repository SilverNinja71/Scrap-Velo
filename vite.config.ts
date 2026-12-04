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
  },
});
