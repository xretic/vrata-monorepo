// SPDX-License-Identifier: Apache-2.0
// Loads one realm's provider: realm by slug, signing keys (generated on first use, B1.8),
// storage adapter (B1.6). Dependencies are injected so the wiring stays testable.

import type { AdapterFactory, FindAccount } from 'oidc-provider';
import { createRealmProvider, type RealmProvider } from './registry.js';

type Jwk = Readonly<Record<string, string>>;

export interface RealmLoaderDeps {
  readonly publicAuthUrl: string;
  readonly cookieKeys: readonly string[];
  findRealm(slug: string): Promise<{ readonly id: string; readonly slug: string } | undefined>;
  ensureKeys(realmId: string): Promise<unknown>;
  loadKeys(realmId: string): Promise<{ readonly privateJwks: readonly Jwk[] }>;
  adapterFor(realmId: string): AdapterFactory;
  readonly findAccount: FindAccount;
}

export function createRealmLoader(
  deps: RealmLoaderDeps,
): (slug: string) => Promise<RealmProvider | undefined> {
  return async (slug) => {
    const realm = await deps.findRealm(slug);
    if (realm === undefined) return undefined;
    await deps.ensureKeys(realm.id);
    const { privateJwks } = await deps.loadKeys(realm.id);
    return createRealmProvider({
      realm: realm.slug,
      publicAuthUrl: deps.publicAuthUrl,
      cookieKeys: deps.cookieKeys,
      jwks: privateJwks,
      adapter: deps.adapterFor(realm.id),
      findAccount: deps.findAccount,
    });
  };
}
