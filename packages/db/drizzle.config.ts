// SPDX-License-Identifier: Apache-2.0
// `pnpm db:generate` only diffs the schema files against the last snapshot: it needs no
// database. The generated SQL is then reviewed and completed by hand (grants) before commit.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  schemaFilter: ['vrata'],
  // The migrate job runs as vrata_owner, which may create objects only in `vrata`.
  migrations: { schema: 'vrata', table: '__drizzle_migrations' },
  strict: true,
});
