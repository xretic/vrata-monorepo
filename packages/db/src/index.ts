// SPDX-License-Identifier: Apache-2.0
export { createDatabase, type DatabaseHandle } from './client.js';
export {
  appendAuditEvent,
  verifyAllAuditChains,
  verifyAuditChain,
  type AuditActorType,
  type AuditEventInput,
  type AuditOutcome,
  type ChainBreak,
  type ChainResult,
  type Database,
  type RealmChainReport,
} from './repositories/audit.js';
export {
  EMAIL_TOKEN_TTL_MS,
  mintEmailToken,
  redeemEmailToken,
  type EmailTokenPurpose,
  type RedeemResult,
} from './repositories/email-tokens.js';
export {
  InvalidDomainEventError,
  RELAY_DEFAULTS,
  relayOnce,
  withEvents,
  type Change,
  type RelayOptions,
  type RelayResult,
} from './repositories/outbox.js';
export {
  createOidcPayloadStore,
  type OidcAdapter,
  type OidcPayload,
  type OidcPayloadStoreOptions,
} from './repositories/oidc-payloads.js';
export { findAccount, type AccountClaims } from './repositories/accounts.js';
export {
  findPasswordLogin,
  recordLogin,
  updatePasswordHash,
  type PasswordLogin,
} from './repositories/credentials.js';
export {
  findClient,
  insertClient,
  type ClientMetadata,
  type NewClient,
} from './repositories/clients.js';
export { findRealmBySlug, type RealmRef } from './repositories/realms.js';
export {
  completePasswordReset,
  requestPasswordReset,
  type NewPassword,
  type ResetResult,
} from './repositories/password-reset.js';
export {
  attemptTotp,
  hasConfirmedTotp,
  startTotpEnrollment,
  type EnrollmentStart,
  type TotpAttempt,
  type TotpAttemptOptions,
} from './repositories/totp.js';
export {
  registerUser,
  verifyEmail,
  type RegistrationInput,
  type RegistrationResult,
} from './repositories/registration.js';
export {
  ensureSigningKeys,
  loadPublicSigningKeys,
  loadSigningKeys,
  rotateAllSigningKeys,
  rotateSigningKeys,
  type EnsureKeysOptions,
  type RealmSigningKeys,
} from './repositories/signing-keys.js';
export * as schema from './schema/index.js';
export { ADMIN_ROLES, findAdminRoles, type AdminRole } from './repositories/admins.js';
