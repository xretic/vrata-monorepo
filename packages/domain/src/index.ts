// SPDX-License-Identifier: Apache-2.0
export {
  blocklistKey,
  createBlocklist,
  parseBlocklist,
  type PasswordBlocklist,
} from './password/blocklist.js';
export {
  MAX_PASSWORD_LENGTH,
  MFA_MIN_LENGTH_FLOOR,
  SINGLE_FACTOR_MIN_LENGTH,
  checkNewPassword,
  normalizePassword,
  passwordLength,
  passwordPolicyFor,
  type PasswordCheck,
  type PasswordPolicy,
  type PolicyResult,
  type RealmPasswordSettings,
} from './password/policy.js';
