import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.mjs'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'scripts/quality/**/*.mjs'],
      reporter: ['text', 'lcov']
    }
  }
});
