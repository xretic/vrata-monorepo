// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // argon2id at 64 MiB takes ~100 ms per hash; property tests run many.
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // docs/plan/backend.md B1.1: 100 % branch coverage.
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});
