// SPDX-License-Identifier: Apache-2.0
// `vrata keys list` and `vrata keys revoke` (B1.8): what an operator needs when a signing key may
// have been stolen (docs/security/signing-key-compromise.md). Shows key IDs and dates only.

import { parseArgs } from 'node:util';
import { realmSlug } from '@vrata/contracts/admin';
import type { listSigningKeys, RevocationResult } from '@vrata/db';

export type KeysCommand =
  | { readonly action: 'list'; readonly realm: string }
  | {
      readonly action: 'revoke';
      readonly realm: string;
      readonly selection: { readonly kid: string } | 'all';
    };

/** `list --realm r`, `revoke --realm r --kid k` or `revoke --realm r --all`, nothing else. */
export function parseKeysArgs(args: readonly string[]): KeysCommand | undefined {
  const [action, ...rest] = args;
  let values: { realm?: string; kid?: string; all?: boolean };
  try {
    ({ values } = parseArgs({
      args: rest,
      options: { realm: { type: 'string' }, kid: { type: 'string' }, all: { type: 'boolean' } },
    }));
  } catch {
    return undefined;
  }
  const realm = realmSlug.safeParse(values.realm);
  if (!realm.success) return undefined;
  const { kid, all } = values;
  if (action === 'list' && kid === undefined && all === undefined) {
    return { action, realm: realm.data };
  }
  // Exactly one of the two: revoking everything is never a default.
  if (action !== 'revoke' || (kid === undefined) === (all === undefined)) return undefined;
  if (kid === undefined) return { action, realm: realm.data, selection: 'all' };
  return kid === '' ? undefined : { action, realm: realm.data, selection: { kid } };
}

export interface KeysDeps {
  list(realm: string): ReturnType<typeof listSigningKeys>;
  revoke(realm: string, selection: { readonly kid: string } | 'all'): Promise<RevocationResult>;
  /** VRATA_PUBLIC_AUTH_URL, to say where the public keys can be checked. */
  readonly publicAuthUrl: string;
  out(line: string): void;
  err(line: string): void;
}

/** Returns the process exit code: 0 done, 1 refused. */
export async function runKeys(command: KeysCommand, deps: KeysDeps): Promise<number> {
  const { realm } = command;
  if (command.action === 'list') {
    const keys = await deps.list(realm);
    if (keys === undefined) {
      deps.err(`refused: there is no realm ${realm}.`);
      return 1;
    }
    for (const key of keys) {
      const since = key.retiredAt ?? key.activatedAt ?? key.createdAt;
      deps.out(`${key.kid}  ${key.alg}  ${key.state.padEnd(7)}  since ${since.toISOString()}`);
    }
    if (keys.length === 0)
      deps.out(`Realm ${realm} has no keys yet; the idp creates them on first use.`);
    return 0;
  }
  const result = await deps.revoke(realm, command.selection);
  if (!result.ok) {
    deps.err(
      result.reason === 'unknown_realm'
        ? `refused: there is no realm ${realm}.`
        : `refused: realm ${realm} has no such key. See: vrata keys list --realm ${realm}`,
    );
    return 1;
  }
  for (const kid of result.revoked) deps.out(`revoked    ${kid}`);
  for (const kid of result.activated) deps.out(`signs now  ${kid}`);
  deps.out('');
  deps.out('idp and admin-api follow within a minute. Restart both if that is too long.');
  deps.out('Applications may trust the old key until they load the public keys again.');
  deps.out('The revoked keys must be gone from:');
  deps.out(`${deps.publicAuthUrl}/realms/${realm}/protocol/openid-connect/certs`);
  deps.out('What to do next: docs/security/signing-key-compromise.md');
  return 0;
}
