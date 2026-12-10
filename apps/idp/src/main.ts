// SPDX-License-Identifier: Apache-2.0
// Open-source entry point: no extensions (ADR-0014). Enterprise builds have their own entry in
// ee/apps/idp. bootstrapIdp has already logged why a start failed; only the exit code is left.

import { bootstrapIdp } from './bootstrap.js';

try {
  await bootstrapIdp({ extensions: [] });
} catch {
  process.exitCode = 1;
}
