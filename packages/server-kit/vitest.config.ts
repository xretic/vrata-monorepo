// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // NestJS uses legacy decorators with metadata. tsc compiles them for the build
  // (packages/tsconfig/nest.json); Oxc does the same for tests.
  oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/test-support/**'],
      // Same floor as apps/idp (docs/contributing/testing.md): this code was its plumbing.
      thresholds: { lines: 85, branches: 80 },
    },
  },
});
