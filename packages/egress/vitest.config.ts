// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // Red zone: the address policy is small and fully testable.
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
    },
  },
});
