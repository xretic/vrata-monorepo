// SPDX-License-Identifier: Apache-2.0
// Open-source entry point: no extensions (ADR-0014). Enterprise builds have their own main.ts.

import { bootstrapIdp } from './bootstrap.js';

await bootstrapIdp({ extensions: [] });
