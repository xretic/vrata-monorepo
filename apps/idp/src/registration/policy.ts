// SPDX-License-Identifier: Apache-2.0
import type { RealmSettings } from '@vrata/contracts/realm-settings';
import { passwordPolicyFor, type PolicyResult } from '@vrata/domain';

/** SEC-AUTH-02: the password policy of a realm, from its settings. */
export function realmPasswordPolicy(settings: RealmSettings): PolicyResult {
  return passwordPolicyFor({
    mfaRequired: settings.mfa.required,
    ...(settings.password.minLength === undefined
      ? {}
      : { minLength: settings.password.minLength }),
  });
}
