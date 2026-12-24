// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // argon2id with m = 64 MiB takes a few hundred milliseconds per hash.
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // docs/contributing/testing.md: packages/crypto 100 % lines and branches.
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});
