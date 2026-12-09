// SPDX-License-Identifier: Apache-2.0
import { host, mailbox, optional, port, secret, secretText, text, withDefault } from '../fields.js';
import type { VrataEnv } from '../fields.js';
import { defineConfig } from '../load.js';
import type { Secret } from '../secret.js';
import {
  buildDatabase,
  buildRuntime,
  buildValkey,
  databaseFields,
  publicAuthUrlField,
  runtimeFields,
  valkeyFields,
  type DatabaseConfig,
  type RuntimeConfig,
  type ValkeyConfig,
} from './shared.js';

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  /** Both set or both unset (Mailpit in development needs none). */
  readonly auth: { readonly user: string; readonly password: Secret } | undefined;
  readonly from: string;
}

export interface WorkerConfig extends RuntimeConfig {
  readonly vrataEnv: VrataEnv;
  /** Base of every link in e-mails; never taken from job or event data (apps/worker/AGENTS.md). */
  readonly publicAuthUrl: string;
  readonly port: number;
  readonly database: DatabaseConfig;
  readonly valkey: ValkeyConfig;
  readonly smtp: SmtpConfig;
}

export const workerConfig = defineConfig({
  service: 'worker',
  fields: {
    ...runtimeFields,
    ...publicAuthUrlField,
    PORT: withDefault(port(), '3002'),
    ...databaseFields,
    ...valkeyFields,
    VRATA_SMTP_HOST: host(),
    VRATA_SMTP_PORT: port(),
    VRATA_SMTP_USER: optional(text('an SMTP user name')),
    VRATA_SMTP_PASSWORD: optional(secret(secretText(1))),
    VRATA_MAIL_FROM: mailbox(),
  },
  check: (values) =>
    (values.VRATA_SMTP_USER === undefined) === (values.VRATA_SMTP_PASSWORD === undefined)
      ? []
      : [
          {
            variable: 'VRATA_SMTP_USER',
            message: 'set VRATA_SMTP_USER and VRATA_SMTP_PASSWORD(_FILE) together, or neither',
          },
        ],
  build: (values, { vrataEnv }): WorkerConfig => ({
    vrataEnv,
    ...buildRuntime(values),
    publicAuthUrl: values.VRATA_PUBLIC_AUTH_URL,
    port: values.PORT,
    database: buildDatabase(values),
    valkey: buildValkey(values),
    smtp: {
      host: values.VRATA_SMTP_HOST,
      port: values.VRATA_SMTP_PORT,
      auth:
        values.VRATA_SMTP_USER !== undefined && values.VRATA_SMTP_PASSWORD !== undefined
          ? { user: values.VRATA_SMTP_USER, password: values.VRATA_SMTP_PASSWORD }
          : undefined,
      from: values.VRATA_MAIL_FROM,
    },
  }),
});
