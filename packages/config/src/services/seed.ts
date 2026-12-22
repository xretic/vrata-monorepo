// SPDX-License-Identifier: Apache-2.0
// The development seed (`pnpm db:seed`, @vrata/db). It writes well-known clients and users with
// passwords printed on a terminal, so it refuses to run in production.
import { filePath, publicOrigin, secret, secretText } from '../fields.js';
import { defineConfig } from '../load.js';
import type { Secret } from '../secret.js';
import {
  buildDatabase,
  buildRuntime,
  databaseFields,
  runtimeFields,
  type DatabaseConfig,
  type RuntimeConfig,
} from './shared.js';

const MIN_CLIENT_SECRET_LENGTH = 32;

export interface SeedConfig extends RuntimeConfig {
  readonly database: DatabaseConfig;
  /** Encrypts the client secrets. */
  readonly kekFile: string;
  readonly publicConsoleUrl: string;
  readonly publicDemoUrl: string;
  /** The same files the console and the demo app read. */
  readonly consoleClientSecret: Secret;
  readonly demoClientSecret: Secret;
}

export const seedConfig = defineConfig({
  service: 'seed',
  fields: {
    ...runtimeFields,
    ...databaseFields,
    VRATA_KEK_FILE: filePath(),
    VRATA_PUBLIC_CONSOLE_URL: publicOrigin(),
    VRATA_PUBLIC_DEMO_URL: publicOrigin(),
    VRATA_CONSOLE_CLIENT_SECRET: secret(secretText(MIN_CLIENT_SECRET_LENGTH)),
    VRATA_DEMO_CLIENT_SECRET: secret(secretText(MIN_CLIENT_SECRET_LENGTH)),
  },
  check: (_values, { vrataEnv }) =>
    vrataEnv === 'production'
      ? [{ variable: 'VRATA_ENV', message: 'is production: the seed is for development only' }]
      : [],
  build: (values): SeedConfig => ({
    ...buildRuntime(values),
    database: buildDatabase(values),
    kekFile: values.VRATA_KEK_FILE,
    publicConsoleUrl: values.VRATA_PUBLIC_CONSOLE_URL,
    publicDemoUrl: values.VRATA_PUBLIC_DEMO_URL,
    consoleClientSecret: values.VRATA_CONSOLE_CLIENT_SECRET,
    demoClientSecret: values.VRATA_DEMO_CLIENT_SECRET,
  }),
});
