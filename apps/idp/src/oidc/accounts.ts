// SPDX-License-Identifier: Apache-2.0
// Clients and accounts as oidc-provider sees them (B1.9). Both are read-only views of the
// database: clients are created by admins (SEC-PROT-10), accounts by registration.

import type { Account, Adapter, AdapterPayload, FindAccount } from 'oidc-provider';

export interface AccountView {
  readonly id: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly displayName: string | null;
}

/**
 * `findAccount` for one realm. The provider filters the returned claims by the granted scopes
 * (`claims` in configuration.ts); unknown and disabled accounts look the same (undefined).
 */
export function accountFinder(
  lookup: (sub: string) => Promise<AccountView | undefined>,
): FindAccount {
  return async (_ctx, sub): Promise<Account | undefined> => {
    const account = await lookup(sub);
    if (account === undefined) return undefined;
    return {
      accountId: account.id,
      claims: () => ({
        sub: account.id,
        email: account.email,
        email_verified: account.emailVerified,
        ...(account.displayName === null ? {} : { name: account.displayName }),
      }),
    };
  };
}

const READ_ONLY = (): Promise<never> =>
  Promise.reject(new Error('clients are managed by admin-api'));

/** The `Client` model adapter: lookups only, writes are refused. */
export function clientAdapter(
  find: (clientId: string) => Promise<AdapterPayload | undefined>,
): Adapter {
  return {
    find: (id) => find(id),
    findByUid: () => Promise.resolve(undefined),
    findByUserCode: () => Promise.resolve(undefined),
    upsert: READ_ONLY,
    consume: READ_ONLY,
    destroy: READ_ONLY,
    revokeByGrantId: READ_ONLY,
  };
}
