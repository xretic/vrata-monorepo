// SPDX-License-Identifier: Apache-2.0
// The one-off rewrap job (@vrata/db): the database as the schema owner, and the KEK file.
import { filePath } from '../fields.js';
import { defineConfig } from '../load.js';
import {
  buildDatabase,
  buildRuntime,
  databaseFields,
  runtimeFields,
  type DatabaseConfig,
  type RuntimeConfig,
} from './shared.js';

export interface RewrapConfig extends RuntimeConfig {
  readonly database: DatabaseConfig;
  readonly kekFile: string;
}

export const rewrapConfig = defineConfig({
  service: 'rewrap',
  fields: { ...runtimeFields, ...databaseFields, VRATA_KEK_FILE: filePath() },
  build: (values): RewrapConfig => ({
    ...buildRuntime(values),
    database: buildDatabase(values),
    kekFile: values.VRATA_KEK_FILE,
  }),
});
