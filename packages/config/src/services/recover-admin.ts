// SPDX-License-Identifier: Apache-2.0
// The one-off job that gives a locked-out administrator a new link (@vrata/db), as the schema owner.
import { defineConfig } from '../load.js';
import {
  buildDatabase,
  buildRuntime,
  databaseFields,
  publicAuthUrlField,
  runtimeFields,
  type DatabaseConfig,
  type RuntimeConfig,
} from './shared.js';

export interface RecoverAdminConfig extends RuntimeConfig {
  /** Base of the printed link. */
  readonly publicAuthUrl: string;
  readonly database: DatabaseConfig;
}

export const recoverAdminConfig = defineConfig({
  service: 'recover-admin',
  fields: { ...runtimeFields, ...publicAuthUrlField, ...databaseFields },
  build: (values): RecoverAdminConfig => ({
    ...buildRuntime(values),
    publicAuthUrl: values.VRATA_PUBLIC_AUTH_URL,
    database: buildDatabase(values),
  }),
});
