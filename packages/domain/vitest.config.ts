// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // docs/contributing/testing.md: packages/domain 95 % lines / 90 % branches (floor, not goal).
      thresholds: { lines: 95, branches: 90 },
    },
  },
});
