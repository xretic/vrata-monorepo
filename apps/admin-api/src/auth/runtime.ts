// SPDX-License-Identifier: Apache-2.0
// Production wiring of the admin-api guard (B1.19): admin database role, public keys of the
// `system` realm, roles of the caller.

import type { AdminApiConfig } from '@vrata/config';
import { createDatabase, findAdminRoles, loadPublicSigningKeys } from '@vrata/db';
import type { AdminAuthDeps } from './admin.guard.js';
import { createAdminTokenVerifier } from './token.js';

export interface AdminAuthRuntime {
  readonly auth: AdminAuthDeps;
  close(): Promise<void>;
}

export function createAdminAuth(
  config: Pick<AdminApiConfig, 'database' | 'adminIssuer'>,
): AdminAuthRuntime {
  const database = createDatabase(config.database, { applicationName: 'vrata-admin-api' });
  const { db } = database;
  return {
    auth: {
      verify: createAdminTokenVerifier({
        issuer: config.adminIssuer,
        loadKeys: () => loadPublicSigningKeys(db, 'system'),
      }),
      findRoles: (userId) => findAdminRoles(db, userId),
    },
    close: () => database.close(),
  };
}
