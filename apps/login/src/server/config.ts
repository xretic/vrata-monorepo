// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { loadConfigOrThrow, loginConfig, type LoginConfig } from '@vrata/config/login';

let config: LoginConfig | undefined;

/** Loaded on first use: `next build` renders nothing and has no configuration. */
export function getConfig(): LoginConfig {
  return (config ??= loadConfigOrThrow(loginConfig));
}
