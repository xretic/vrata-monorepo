// SPDX-License-Identifier: Apache-2.0
import { dockerAvailable } from '@vrata/testing';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // The first run on a machine pulls the PostgreSQL image.
    hookTimeout: 180_000,
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/index.ts', 'src/migrate.ts'],
      // Skipped without Docker (laptops only), so there is nothing to measure then.
      ...(dockerAvailable() && { thresholds: { lines: 90, branches: 80 } }),
    },
  },
});
