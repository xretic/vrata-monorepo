// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';
import { dockerAvailable } from './src/docker.js';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // The first run on a machine pulls the images.
    hookTimeout: 180_000,
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/index.ts'],
      // Without Docker the container tests are skipped, so there is nothing to measure. CI
      // always has Docker: scripts/test.mjs fails there without it.
      ...(dockerAvailable() && { thresholds: { lines: 70, branches: 60 } }),
    },
  },
});
