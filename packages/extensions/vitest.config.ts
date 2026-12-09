// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // docs/contributing/testing.md: "others" 70 % lines / 60 % branches (floor, not goal).
      thresholds: { lines: 70, branches: 60 },
    },
  },
});
