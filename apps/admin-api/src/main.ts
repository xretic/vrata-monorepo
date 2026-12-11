// SPDX-License-Identifier: Apache-2.0
// Open-source entry point: no extensions (ADR-0014). Enterprise builds have their own entry in
// ee/apps/admin-api. bootstrapAdminApi has already logged why a start failed; only the exit
// code is left.

import { bootstrapAdminApi } from './bootstrap.js';

try {
  await bootstrapAdminApi({ extensions: [] });
} catch {
  process.exitCode = 1;
}
