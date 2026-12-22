// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    setupFiles: ['reflect-metadata'],
    // Real argon2id (64 MiB) and RSA keys: over the default 5 s on a busy machine.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts only wires process signals and exit codes around bootstrapIdp.
      exclude: ['src/**/*.test.ts', 'src/main.ts', 'src/oidc/test-support.ts'],
      // docs/contributing/testing.md: apps/idp 85 % lines / 80 % branches (floor, not goal).
      thresholds: { lines: 85, branches: 80 },
    },
  },
});
