// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    setupFiles: ['reflect-metadata'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // Runtime of the red-zone idp: same floor as apps/idp (docs/contributing/testing.md).
      thresholds: { lines: 85, branches: 80 },
    },
  },
});
