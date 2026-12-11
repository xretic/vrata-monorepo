// SPDX-License-Identifier: Apache-2.0
// Public API of @vrata/domain: pure business rules, no I/O.

export {
  checkPassword,
  createBlocklist,
  normalizePasswordForVerification,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH_SINGLE_FACTOR,
  PASSWORD_MIN_LENGTH_WITH_MFA,
  passwordPolicy,
} from './password/policy.js';
export type {
  Blocklist,
  PasswordCheck,
  PasswordPolicy,
  PasswordRejection,
  PolicyResult,
} from './password/policy.js';
