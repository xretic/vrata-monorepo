// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // Pure rules: every branch is a decision (packages/domain/AGENTS.md: exhaustive tests).
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});
