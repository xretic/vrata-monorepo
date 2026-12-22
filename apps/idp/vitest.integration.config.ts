// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

/** Tests against real PostgreSQL and Valkey; `pnpm test:integration` starts both. */
export default defineConfig({
  test: {
    include: ['integration/**/*.test.ts'],
    setupFiles: ['reflect-metadata'],
    // One database for all files: they run one after another.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
