// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { consoleConfig, loadConfigOrThrow, type ConsoleConfig } from '@vrata/config/console';

let config: ConsoleConfig | undefined;

/** Loaded on first use: `next build` renders nothing and has no configuration. */
export function getConfig(): ConsoleConfig {
  return (config ??= loadConfigOrThrow(consoleConfig));
}

/**
 * `next dev` without any configuration shows sample data and has no sign-in. Both conditions
 * must hold: a production build never has sample data, whatever its environment says.
 */
export function isDemo(): boolean {
  return process.env.NODE_ENV === 'development' && process.env['VRATA_ENV'] === undefined;
}

/** Where writes must come from (SEC-SESS-03). */
export function consoleOrigin(): string {
  return isDemo() ? 'http://localhost:3200' : getConfig().publicConsoleUrl;
}
