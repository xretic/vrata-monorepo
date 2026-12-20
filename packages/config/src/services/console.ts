// SPDX-License-Identifier: Apache-2.0
// `@vrata/config/console`: server side of the admin console, a confidential client of the
// `system` realm (ADR-0009). Import it only from modules marked `server-only`.
import {
  publicOrigin,
  secret,
  secretKeys,
  secretText,
  serviceUrl,
  text,
  withDefault,
} from '../fields.js';
import { defineConfig } from '../load.js';
import type { Secret } from '../secret.js';
import { buildValkey, valkeyFields, type ValkeyConfig } from './shared.js';

const MIN_CLIENT_SECRET_LENGTH = 32;

export interface ConsoleConfig {
  /** Our own origin: redirect URI, and where writes must come from. */
  readonly publicConsoleUrl: string;
  /** The `system` realm (ADR-0010). */
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: Secret;
  /**
   * 32 bytes in base64 each: encrypt sessions in Valkey (docs/security/cryptography.md). The
   * first one seals; older ones still open what they sealed (docs/security/secrets.md).
   */
  readonly sessionKeys: readonly Secret[];
  readonly adminApiUrl: string;
  readonly valkey: ValkeyConfig;
}

export const consoleConfig = defineConfig({
  service: 'console',
  fields: {
    VRATA_PUBLIC_AUTH_URL: publicOrigin(),
    VRATA_PUBLIC_CONSOLE_URL: publicOrigin(),
    VRATA_ADMIN_API_URL: serviceUrl(['http:', 'https:']),
    VRATA_CONSOLE_CLIENT_ID: withDefault(text('a client ID'), 'console'),
    VRATA_CONSOLE_CLIENT_SECRET: secret(secretText(MIN_CLIENT_SECRET_LENGTH)),
    VRATA_CONSOLE_SESSION_KEY: secretKeys(),
    ...valkeyFields,
  },
  build: (values): ConsoleConfig => ({
    publicConsoleUrl: values.VRATA_PUBLIC_CONSOLE_URL,
    issuer: `${values.VRATA_PUBLIC_AUTH_URL}/realms/system`,
    clientId: values.VRATA_CONSOLE_CLIENT_ID,
    clientSecret: values.VRATA_CONSOLE_CLIENT_SECRET,
    sessionKeys: values.VRATA_CONSOLE_SESSION_KEY,
    adminApiUrl: values.VRATA_ADMIN_API_URL,
    valkey: buildValkey(values),
  }),
});

export { loadConfigOrExit, loadConfigOrThrow } from '../load.js';
export type { Secret } from '../secret.js';
export type { ValkeyConfig } from './shared.js';
