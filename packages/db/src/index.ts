// SPDX-License-Identifier: Apache-2.0
// Public API of @vrata/db. The Drizzle schema stays inside: services use the repositories
// (B1.2b), never drizzle-orm (AGENTS.md).
export { migrate, readMigrations, type Migration, type MigrationResult } from './migrator.js';
