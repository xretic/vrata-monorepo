// SPDX-License-Identifier: Apache-2.0
// Production wiring of the OIDC layer: database pool for the idp role, key-encryption keyring,
// realm loader and provider registry.

import type { IdpConfig } from '@vrata/config';
import { loadKeyringFile } from '@vrata/crypto';
import {
  appendAuditEvent,
  createDatabase,
  createOidcPayloadStore,
  ensureSigningKeys,
  findAccount,
  findClient,
  findRealmBySlug,
  loadSigningKeys,
} from '@vrata/db';
import type { Logger } from '@vrata/logger';
import type { AdapterFactory } from 'oidc-provider';
import type { TokenReuse } from './configuration.js';
import { createRealmLoader } from './realm-loader.js';
import { createProviderRegistry, type ProviderRegistry } from './registry.js';

export interface OidcRuntime {
  readonly registry: ProviderRegistry;
  readonly publicAuthUrl: string;
  close(): Promise<void>;
}

/** The configuration the OIDC layer reads. */
export type OidcRuntimeConfig = Pick<
  IdpConfig,
  'publicAuthUrl' | 'kekFile' | 'cookieKeys' | 'database'
>;

/** SEC-PROT-04/05: who presented the token is the client; the account is the target. */
export function tokenReuseAudit(realmId: string, event: TokenReuse) {
  return {
    realmId,
    actorType: 'client' as const,
    ...(event.clientId === undefined ? {} : { actorId: event.clientId }),
    action: 'token.reuse_detected',
    ...(event.accountId === undefined ? {} : { targetType: 'user', targetId: event.accountId }),
    outcome: 'failure' as const,
    details: { grant_type: event.grantType, grant_revoked: true },
  };
}

export function createOidcRuntime(config: OidcRuntimeConfig, logger: Logger): OidcRuntime {
  const keyring = loadKeyringFile(config.kekFile);
  const database = createDatabase(config.database, { applicationName: 'vrata-idp' });
  const { db } = database;
  const adapterFor =
    (realmId: string): AdapterFactory =>
    (model) =>
      createOidcPayloadStore(db, realmId, model);
  const registry = createProviderRegistry({
    load: createRealmLoader({
      publicAuthUrl: config.publicAuthUrl,
      cookieKeys: config.cookieKeys.map((key) => key.reveal()),
      findRealm: (slug) => findRealmBySlug(db, slug),
      ensureKeys: (realmId) => ensureSigningKeys(db, keyring, realmId),
      loadKeys: (realmId) => loadSigningKeys(db, keyring, realmId),
      adapterFor,
      findClient: (realmId, clientId) => findClient(db, keyring, realmId, clientId),
      findAccount: (realmId, sub) => findAccount(db, realmId, sub),
      auditTokenReuse: (realmId, event) => appendAuditEvent(db, tokenReuseAudit(realmId, event)),
      reportError: (error) => {
        logger.error({ err: error }, 'oidc event handler failed');
      },
    }),
  });
  return {
    registry,
    publicAuthUrl: config.publicAuthUrl,
    async close() {
      registry.close();
      await database.close();
    },
  };
}
