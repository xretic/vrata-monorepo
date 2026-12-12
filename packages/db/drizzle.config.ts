// SPDX-License-Identifier: Apache-2.0
// `pnpm db:generate` compares src/schema with migrations/meta and writes the next SQL file. It
// needs no database. Migrations are applied by src/migrate.ts, never by drizzle-kit.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema',
  out: './migrations',
});
