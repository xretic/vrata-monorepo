// SPDX-License-Identifier: Apache-2.0
export { createDatabase, type DatabaseHandle } from './client.js';
export {
	appendAuditEvent,
	auditHeads,
	verifyAllAuditChains,
	verifyAuditChain,
	type AuditActorType,
	type AuditAnchor,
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
export { outboxBacklog, retryDeadEvents, type OutboxBacklog } from './repositories/outbox-state.js';
export {
	AlreadyConsumedError,
	createOidcPayloadStore,
	type OidcAdapter,
	type OidcPayload,
	type OidcPayloadStoreOptions,
} from './repositories/oidc-payloads.js';
export { findAccount, signInRevoked, type AccountClaims } from './repositories/accounts.js';
export {
	currentPasswordHash,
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
export {
	findEmailLinkPages,
	findMailRecipient,
	type MailRecipient,
} from './repositories/mail-recipients.js';
export { findRealmBySlug, type RealmRef } from './repositories/realms.js';
export {
	createRealm,
	listRealms,
	type CreateRealmResult,
	type NewRealm,
	getRealmBranding,
	setRealmBranding,
	type RealmSummary,
} from './repositories/realm-admin.js';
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
	type VerifyEmailResult,
} from './repositories/registration.js';
export type { RequestContext } from './repositories/request-context.js';
export {
	ensureSigningKeys,
	loadPublicSigningKeys,
	loadSigningKeys,
	rotateAllSigningKeys,
	rotateSigningKeys,
	type EnsureKeysOptions,
	type RealmSigningKeys,
} from './repositories/signing-keys.js';
export {
	listSigningKeys,
	revokeSigningKeys,
	type RevocationResult,
} from './repositories/key-revocation.js';
export * as schema from './schema/index.js';
export { ADMIN_ROLES, findAdminRoles, type AdminRole } from './repositories/admins.js';
export {
	createClient,
	getClient,
	listClients,
	rotateClientSecret,
	setClientEmailLinks,
	setClientHeadless,
	updateClient,
	type AdminActor,
	type ClientGrantType,
	type ClientSpec,
	type ClientSummary,
	type ClientType,
	type CreateClientResult,
	type EmailLinkPages,
	type HeadlessChangeResult,
	type RotateSecretResult,
} from './repositories/client-admin.js';
export {
	getUser,
	revokeUserSessions,
	searchUsers,
	setUserStatus,
	type UserCommandResult,
	type UserDetails,
	type UserSummary,
} from './repositories/user-admin.js';
export { queryAuditEvents, type AuditQuery, type AuditRecord } from './repositories/audit-query.js';
export { bootstrapOwner, type BootstrapResult } from './repositories/bootstrap.js';
export {
	PURGE_DEFAULTS,
	purgeExpired,
	type PurgeOptions,
	type PurgeResult,
} from './repositories/maintenance.js';
