// SPDX-License-Identifier: Apache-2.0
// Loads one realm's provider: realm by slug, signing keys (generated on first use, B1.8),
// storage adapter (B1.6), clients and accounts of that realm only (B1.9). Dependencies are
// injected so the wiring stays testable.

import type { AdapterFactory, AdapterPayload } from 'oidc-provider';
import { accountFinder, clientAdapter, type AccountView } from './accounts.js';
import { createRealmProvider, type RealmProvider } from './registry.js';

type Jwk = Readonly<Record<string, string>>;

export interface RealmLoaderDeps {
  readonly publicAuthUrl: string;
  readonly cookieKeys: readonly string[];
  findRealm(slug: string): Promise<{ readonly id: string; readonly slug: string } | undefined>;
  ensureKeys(realmId: string): Promise<unknown>;
  loadKeys(realmId: string): Promise<{ readonly privateJwks: readonly Jwk[] }>;
  /** Storage for every model except `Client`. */
  adapterFor(realmId: string): AdapterFactory;
  findClient(realmId: string, clientId: string): Promise<AdapterPayload | undefined>;
  findAccount(realmId: string, sub: string): Promise<AccountView | undefined>;
}

export function createRealmLoader(
  deps: RealmLoaderDeps,
): (slug: string) => Promise<RealmProvider | undefined> {
  return async (slug) => {
    const realm = await deps.findRealm(slug);
    if (realm === undefined) return undefined;
    await deps.ensureKeys(realm.id);
    const { privateJwks } = await deps.loadKeys(realm.id);
    const storage = deps.adapterFor(realm.id);
    const clients = clientAdapter((clientId) => deps.findClient(realm.id, clientId));
    return createRealmProvider({
      realm: realm.slug,
      publicAuthUrl: deps.publicAuthUrl,
      cookieKeys: deps.cookieKeys,
      jwks: privateJwks,
      adapter: (model) => (model === 'Client' ? clients : storage(model)),
      findAccount: accountFinder((sub) => deps.findAccount(realm.id, sub)),
    });
  };
}
