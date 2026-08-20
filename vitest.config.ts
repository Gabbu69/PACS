import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    coverage: {
      reporter: ['text', 'json-summary'],
    },
  },
});
