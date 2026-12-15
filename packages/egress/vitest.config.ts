// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // docs/contributing/testing.md: "others" 70 % / 60 %; the guard is held to 90 % / 85 %.
      thresholds: { lines: 90, branches: 85 },
    },
  },
});
