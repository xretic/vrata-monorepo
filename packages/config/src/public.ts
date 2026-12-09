// SPDX-License-Identifier: Apache-2.0
// `@vrata/config/public`: the subset frontend apps (login, console, demo-rp) may import. It
// defines no secret fields, so nothing secret can reach a frontend through it.

import { optional, publicOrigin } from './fields.js';
import type { VrataEnv } from './fields.js';
import { defineConfig } from './load.js';

export interface PublicConfig {
  readonly vrataEnv: VrataEnv;
  readonly publicAuthUrl: string;
  readonly publicConsoleUrl: string | undefined;
  readonly publicDemoUrl: string | undefined;
}

export const publicConfig = defineConfig({
  service: 'public',
  fields: {
    VRATA_PUBLIC_AUTH_URL: publicOrigin(),
    VRATA_PUBLIC_CONSOLE_URL: optional(publicOrigin()),
    VRATA_PUBLIC_DEMO_URL: optional(publicOrigin()),
  },
  build: (values, { vrataEnv }): PublicConfig => ({
    vrataEnv,
    publicAuthUrl: values.VRATA_PUBLIC_AUTH_URL,
    publicConsoleUrl: values.VRATA_PUBLIC_CONSOLE_URL,
    publicDemoUrl: values.VRATA_PUBLIC_DEMO_URL,
  }),
});

export { formatProblems, loadConfig, loadConfigOrExit } from './load.js';
export type { ConfigProblem, LoadResult } from './load.js';
