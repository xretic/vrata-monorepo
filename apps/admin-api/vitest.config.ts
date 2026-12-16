// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    setupFiles: ['reflect-metadata'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts only wires process signals and exit codes around bootstrapIdp.
      exclude: [
        'src/**/*.test.ts',
        'src/main.ts',
        'src/cli/main.ts',
        'src/auth/test-tokens.ts',
        'src/manage/test-services.ts',
      ],
      // docs/contributing/testing.md: "others" 70 % lines / 60 % branches (floor, not goal).
      thresholds: { lines: 70, branches: 60 },
    },
  },
});
