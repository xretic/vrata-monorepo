// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // Some tests build a database of their own (every migration), which a busy machine makes slow.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // They only wire configuration, connection and exit code around runMigrations and
      // seedDevelopment.
      exclude: ['src/**/*.test.ts', 'src/migrate.ts', 'src/seed.ts'],
      // docs/contributing/testing.md: "others" 70 % / 60 %.
      thresholds: { lines: 70, branches: 60 },
    },
  },
});
