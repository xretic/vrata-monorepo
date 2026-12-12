// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from '../load.js';
import {
  buildDatabase,
  buildRuntime,
  databaseFields,
  runtimeFields,
  type DatabaseConfig,
  type RuntimeConfig,
} from './shared.js';

/** The one-off migration job: the only process that connects as `vrata_owner`. */
export interface MigrateConfig extends RuntimeConfig {
  readonly database: DatabaseConfig;
}

export const migrateConfig = defineConfig({
  service: 'migrate',
  fields: { ...runtimeFields, ...databaseFields },
  build: (values): MigrateConfig => ({
    ...buildRuntime(values),
    database: buildDatabase(values),
  }),
});
