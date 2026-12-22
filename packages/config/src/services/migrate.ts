// SPDX-License-Identifier: Apache-2.0
// The one-off migrate job (@vrata/db): only the database, as the schema owner.
import type { VrataEnv } from '../fields.js';
import { defineConfig } from '../load.js';
import {
  buildDatabase,
  buildRuntime,
  databaseFields,
  runtimeFields,
  type DatabaseConfig,
  type RuntimeConfig,
} from './shared.js';

export interface MigrateConfig extends RuntimeConfig {
  readonly vrataEnv: VrataEnv;
  readonly database: DatabaseConfig;
}

export const migrateConfig = defineConfig({
  service: 'migrate',
  fields: { ...runtimeFields, ...databaseFields },
  build: (values, { vrataEnv }): MigrateConfig => ({
    vrataEnv,
    ...buildRuntime(values),
    database: buildDatabase(values),
  }),
});
