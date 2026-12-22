// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // migrate.ts only wires configuration, connection and exit code around runMigrations.
      exclude: ['src/**/*.test.ts', 'src/migrate.ts'],
      // docs/contributing/testing.md: "others" 70 % / 60 %.
      thresholds: { lines: 70, branches: 60 },
    },
  },
});
