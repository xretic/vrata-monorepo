// SPDX-License-Identifier: Apache-2.0
// Production wiring of the OIDC layer: database pool for the idp role, key-encryption keyring,
// realm loader and provider registry.

import type { IdpConfig } from '@vrata/config';
import { loadKeyringFile } from '@vrata/crypto';
import {
  createDatabase,
  createOidcPayloadStore,
  ensureSigningKeys,
  findRealmBySlug,
  loadSigningKeys,
} from '@vrata/db';
import type { Adapter, AdapterFactory, FindAccount } from 'oidc-provider';
import { createRealmLoader } from './realm-loader.js';
import { createProviderRegistry, type ProviderRegistry } from './registry.js';

/** Until clients are read from the database (B1.9), no client exists. */
const NO_CLIENTS: Adapter = {
  find: () => Promise.resolve(undefined),
  findByUid: () => Promise.resolve(undefined),
  findByUserCode: () => Promise.resolve(undefined),
  upsert: () => Promise.reject(new Error('clients are managed by admin-api')),
  consume: () => Promise.reject(new Error('clients are managed by admin-api')),
  destroy: () => Promise.reject(new Error('clients are managed by admin-api')),
  revokeByGrantId: () => Promise.reject(new Error('clients are managed by admin-api')),
};

/** Until accounts are wired (B1.9), no account is found. */
const findNoAccount: FindAccount = () => undefined;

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

export function createOidcRuntime(config: OidcRuntimeConfig): OidcRuntime {
  const keyring = loadKeyringFile(config.kekFile);
  const database = createDatabase(config.database, { applicationName: 'vrata-idp' });
  const { db } = database;
  const adapterFor =
    (realmId: string): AdapterFactory =>
    (model) =>
      model === 'Client' ? NO_CLIENTS : createOidcPayloadStore(db, realmId, model);
  const registry = createProviderRegistry({
    load: createRealmLoader({
      publicAuthUrl: config.publicAuthUrl,
      cookieKeys: config.cookieKeys.map((key) => key.reveal()),
      findRealm: (slug) => findRealmBySlug(db, slug),
      ensureKeys: (realmId) => ensureSigningKeys(db, keyring, realmId),
      loadKeys: (realmId) => loadSigningKeys(db, keyring, realmId),
      adapterFor,
      findAccount: findNoAccount,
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
