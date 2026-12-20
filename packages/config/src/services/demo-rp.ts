// SPDX-License-Identifier: Apache-2.0
// `@vrata/config/demo-rp`: the example relying party, for development and CI only.
import { publicOrigin, secret, secretText, text, withDefault } from '../fields.js';
import { defineConfig } from '../load.js';
import type { Secret } from '../secret.js';

export interface DemoRpConfig {
  readonly publicDemoUrl: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: Secret;
}

export const demoRpConfig = defineConfig({
  service: 'demo-rp',
  fields: {
    VRATA_PUBLIC_AUTH_URL: publicOrigin(),
    VRATA_PUBLIC_DEMO_URL: publicOrigin(),
    VRATA_DEMO_REALM: withDefault(text('a realm name'), 'default'),
    VRATA_DEMO_CLIENT_ID: withDefault(text('a client ID'), 'demo-rp'),
    VRATA_DEMO_CLIENT_SECRET: secret(secretText(32)),
  },
  check: (_values, { vrataEnv }) =>
    vrataEnv === 'production'
      ? [{ variable: 'VRATA_ENV', message: 'demo-rp must never run in production' }]
      : [],
  build: (values): DemoRpConfig => ({
    publicDemoUrl: values.VRATA_PUBLIC_DEMO_URL,
    issuer: `${values.VRATA_PUBLIC_AUTH_URL}/realms/${values.VRATA_DEMO_REALM}`,
    clientId: values.VRATA_DEMO_CLIENT_ID,
    clientSecret: values.VRATA_DEMO_CLIENT_SECRET,
  }),
});

export { loadConfigOrExit, loadConfigOrThrow } from '../load.js';
