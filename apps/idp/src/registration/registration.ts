// SPDX-License-Identifier: Apache-2.0
// Self-registration (B1.14). The realm must allow it; the password must pass the realm's policy
// (SEC-AUTH-02). Then the password is hashed in every case, new e-mail or taken, so both take
// the same time and get the same answer (SEC-AUTH-03); the database layer records which.

import type { RealmSettings } from '@vrata/contracts/realm-settings';
import { hashPassword } from '@vrata/crypto';
import { checkNewPassword, passwordPolicyFor, type PasswordBlocklist } from '@vrata/domain';

interface RegistrationRequest {
  readonly realmId: string;
  readonly settings: RealmSettings;
  readonly email: string;
  readonly password: string;
  readonly ip?: string;
  readonly userAgent?: string;
}

export interface RegistrationDeps {
  readonly blocklist: PasswordBlocklist;
  register(input: {
    readonly realmId: string;
    readonly email: string;
    readonly passwordHash: string;
    readonly ip?: string;
    readonly userAgent?: string;
  }): Promise<unknown>;
}

type RegistrationOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'disabled' | 'misconfigured' }
  | {
      readonly ok: false;
      readonly reason: 'weak_password';
      readonly detail: 'too_short' | 'too_long' | 'blocklisted';
    };

export interface Registration {
  register(request: RegistrationRequest): Promise<RegistrationOutcome>;
}

export function createRegistration(deps: RegistrationDeps): Registration {
  return {
    async register(request) {
      if (!request.settings.registration.enabled) return { ok: false, reason: 'disabled' };
      const policy = passwordPolicyFor({
        mfaRequired: request.settings.mfa.required,
        ...(request.settings.password.minLength === undefined
          ? {}
          : { minLength: request.settings.password.minLength }),
      });
      if (!policy.ok) return { ok: false, reason: 'misconfigured' };
      const check = checkNewPassword(request.password, policy.policy, deps.blocklist);
      if (!check.ok) return { ok: false, reason: 'weak_password', detail: check.reason };
      const passwordHash = await hashPassword(check.normalized);
      await deps.register({
        realmId: request.realmId,
        email: request.email,
        passwordHash,
        ...(request.ip === undefined ? {} : { ip: request.ip }),
        ...(request.userAgent === undefined ? {} : { userAgent: request.userAgent }),
      });
      return { ok: true };
    },
  };
}
