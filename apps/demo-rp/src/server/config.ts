// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { demoRpConfig, loadConfigOrThrow, type DemoRpConfig } from '@vrata/config/demo-rp';

let config: DemoRpConfig | undefined;

/** Loaded on first use: `next build` has no configuration. */
export function getConfig(): DemoRpConfig {
  return (config ??= loadConfigOrThrow(demoRpConfig));
}
