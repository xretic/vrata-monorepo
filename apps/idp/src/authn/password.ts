// SPDX-License-Identifier: Apache-2.0
// Password sign-in (B1.11). SEC-AUTH-03: an unknown e-mail, a user without a password, a
// disabled user and a wrong password all give the same answer after the same argon2 work
// (a dummy hash stands in for the missing one). SEC-AUTH-01: outdated hashes are replaced.

import { hashPassword, needsRehash, randomToken, verifyPassword } from '@vrata/crypto';
import { MAX_PASSWORD_LENGTH, normalizePassword, passwordLength } from '@vrata/domain';

export interface StoredLogin {
  readonly userId: string;
  readonly hash: string;
  readonly active: boolean;
}

export interface PasswordAuthDeps {
  findLogin(realmId: string, email: string): Promise<StoredLogin | undefined>;
  /** Replaces `checkedHash` only if it is still stored (a reset may have won meanwhile). */
  rehash(userId: string, checkedHash: string, hash: string): Promise<void>;
}

type PasswordAuthResult =
  | { readonly ok: true; readonly userId: string }
  | {
      readonly ok: false;
      /** For the audit log only; the client always sees `invalid_credentials`. */
      readonly reason: 'unknown_account' | 'wrong_password' | 'disabled' | 'too_long';
      readonly userId?: string;
    };

export interface PasswordAuthenticator {
  authenticate(realmId: string, email: string, password: string): Promise<PasswordAuthResult>;
}

export async function createPasswordAuthenticator(
  deps: PasswordAuthDeps,
): Promise<PasswordAuthenticator> {
  // Hash of a random value nobody knows, with the current parameters: verifying against it
  // costs exactly what verifying a real password costs.
  const dummyHash = await hashPassword(randomToken());

  return {
    async authenticate(realmId, email, password) {
      const normalized = normalizePassword(password);
      // SEC-AUTH-05: never hand argon2 more than the policy maximum.
      if (passwordLength(normalized) > MAX_PASSWORD_LENGTH)
        return { ok: false, reason: 'too_long' };
      const login = await deps.findLogin(realmId, email.trim());
      const valid = await verifyPassword(login?.hash ?? dummyHash, normalized);
      if (login === undefined) return { ok: false, reason: 'unknown_account' };
      if (!valid) return { ok: false, reason: 'wrong_password', userId: login.userId };
      if (!login.active) return { ok: false, reason: 'disabled', userId: login.userId };
      if (needsRehash(login.hash)) {
        await deps.rehash(login.userId, login.hash, await hashPassword(normalized));
      }
      return { ok: true, userId: login.userId };
    },
  };
}
