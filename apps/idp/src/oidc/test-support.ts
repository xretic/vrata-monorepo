// SPDX-License-Identifier: Apache-2.0
// Test helpers for the OIDC layer: an in-memory adapter and a realm provider with one public
// client. Imported by tests only (excluded from coverage and from the build output).

import { generateSigningKey } from '@vrata/crypto';
import type { Adapter, AdapterPayload } from 'oidc-provider';
import { createRealmProvider, type RealmProvider } from './registry.js';

export const PUBLIC_AUTH_URL = 'https://auth.example.test';
export const REDIRECT_URI = 'https://app.example.test/callback';

const CLIENT: AdapterPayload = {
  client_id: 'demo',
  token_endpoint_auth_method: 'none',
  redirect_uris: [REDIRECT_URI],
  grant_types: ['authorization_code'],
  response_types: ['code'],
};

export function memoryAdapter(model: string): Adapter {
  const store = new Map<string, AdapterPayload>();
  return {
    find: (id) =>
      Promise.resolve(model === 'Client' && id === 'demo' ? { ...CLIENT } : store.get(id)),
    findByUid: (uid) => Promise.resolve([...store.values()].find((payload) => payload.uid === uid)),
    findByUserCode: () => Promise.resolve(undefined),
    upsert: (id, payload) => {
      store.set(id, payload);
      return Promise.resolve();
    },
    consume: (id) => {
      const payload = store.get(id);
      if (payload !== undefined) store.set(id, { ...payload, consumed: Date.now() });
      return Promise.resolve();
    },
    destroy: (id) => {
      store.delete(id);
      return Promise.resolve();
    },
    revokeByGrantId: () => Promise.resolve(),
  };
}

export async function testRealmProvider(realm = 'acme'): Promise<RealmProvider> {
  // Both algorithms, as ensureSigningKeys provides them (B1.8); RS256 is the client default.
  const keys = await Promise.all([generateSigningKey('RS256'), generateSigningKey('ES256')]);
  return createRealmProvider({
    realm,
    publicAuthUrl: PUBLIC_AUTH_URL,
    cookieKeys: ['test-cookie-key-generated-at-runtime-0123456789'],
    jwks: keys.map((key) => key.privateJwk),
    adapter: memoryAdapter,
    findAccount: () => undefined,
  });
}
