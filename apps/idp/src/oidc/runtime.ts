// SPDX-License-Identifier: Apache-2.0
// Production wiring of the OIDC layer: database pool for the idp role, key-encryption keyring,
// realm loader and provider registry.

import type { IdpConfig } from '@vrata/config';
import { loadKeyringFile } from '@vrata/crypto';
import {
	appendAuditEvent,
	createDatabase,
	createOidcPayloadStore,
	currentPasswordHash,
	ensureSigningKeys,
	findAccount,
	findClient,
	findPasswordLogin,
	findRoleNames,
	hasConfirmedTotp,
	findRealmBySlug,
	loadSigningKeys,
	recordLogin,
	completePasswordReset,
	isInvited,
	isUserAvatar,
	registerUser,
	startTotpEnrollment,
	attemptTotp,
	requestPasswordReset,
	updatePasswordHash,
	verifyEmail,
} from '@vrata/db';
import type { HealthContributor } from '@vrata/extensions';
import type { Logger } from '@vrata/logger';
import { createWorkLimiter, loadCommonPasswords, PASSWORD_WORK } from '@vrata/passwords';
import { dependencyCheck } from '@vrata/server';
import { createAvatars, createObjectStore, isAvatarName, type Avatars } from '@vrata/storage';
import type { AdapterFactory } from 'oidc-provider';
import { createPasswordAuthenticator } from '../authn/password.js';
import { AUTH_SESSION_MODEL, refuseLostConsumeRace } from './adapter.js';
import { createTotpService } from '../authn/totp.js';
import { createPasswordReset } from '../registration/password-reset.js';
import { createRegistration } from '../registration/registration.js';
import { createEmailVerification } from '../registration/verify-email.js';
import { createAttemptLimits } from '../security/attempt-limits.js';
import { createChallenges } from '../security/challenge.js';
import { connectCounters } from '../security/valkey.js';
import type { InteractionServices, LimitEvent, LoginEvent } from '../interaction/services.js';
import type { SignedOut, TokenReuse } from './configuration.js';
import { connectInvalidations } from './invalidations.js';
import { createRealmLoader } from './realm-loader.js';
import { createProviderRegistry, type ProviderRegistry } from './registry.js';

export interface OidcRuntime {
	readonly registry: ProviderRegistry;
	readonly publicAuthUrl: string;
	readonly interaction?: InteractionServices;
	readonly avatars?: Pick<Avatars, 'read'>;
	readonly health: readonly HealthContributor[];
	close(): Promise<void>;
}

/** How long a realm's provider is reused before it is built again from the database. */
const REALM_CACHE_MAX_AGE_MS = 60_000;
/** However many messages come that it changed, a realm is not built again more often than this. */
const REALM_CACHE_MIN_AGE_MS = 1_000;

/** The configuration the OIDC layer reads. */
export type OidcRuntimeConfig = Pick<
	IdpConfig,
	| 'vrataEnv'
	| 'publicAuthUrl'
	| 'kekFile'
	| 'storage'
	| 'cookieKeys'
	| 'database'
	| 'valkey'
	| 'consoleRegistration'
>;

/** SEC-PROT-04/05: who presented the token is the client; the account is the target. */
export function tokenReuseAudit(realmId: string, event: TokenReuse) {
	return {
		realmId,
		actorType: 'client' as const,
		...(event.clientId === undefined ? {} : { actorId: event.clientId }),
		action: 'token.reuse_detected',
		...(event.accountId === undefined ? {} : { targetType: 'user', targetId: event.accountId }),
		outcome: 'failure' as const,
		details: { grant_type: event.grantType, grant_revoked: true },
	};
}

export function signOutAudit(realmId: string, event: SignedOut) {
	return {
		realmId,
		actorType: 'user' as const,
		actorId: event.accountId,
		action: 'user.logout',
		targetType: 'user',
		targetId: event.accountId,
		outcome: 'success' as const,
		ip: event.ip,
		...(event.userAgent === undefined ? {} : { userAgent: event.userAgent.slice(0, 512) }),
		details: event.clientId === undefined ? {} : { client_id: event.clientId },
	};
}

/** Every sign-in attempt (SEC-LOG): the e-mail typed is never recorded, only the outcome. */
export function loginAudit(event: LoginEvent) {
	return {
		realmId: event.realmId,
		actorType: 'user' as const,
		...(event.userId === undefined
			? {}
			: { actorId: event.userId, targetType: 'user', targetId: event.userId }),
		action: 'user.login',
		outcome: event.outcome,
		...(event.ip === undefined ? {} : { ip: event.ip }),
		...(event.userAgent === undefined ? {} : { userAgent: event.userAgent.slice(0, 512) }),
		details: {
			method: 'password',
			...(event.clientId === undefined ? {} : { client_id: event.clientId }),
			...(event.reason === undefined ? {} : { reason: event.reason }),
			...(event.headless === undefined ? {} : { headless: event.headless }),
		},
	};
}

/** Registration without an invitation: like the typed e-mail elsewhere, the address is not recorded. */
function uninvitedAudit(event: {
	readonly realmId: string;
	readonly ip?: string;
	readonly userAgent?: string;
}) {
	return {
		realmId: event.realmId,
		actorType: 'user' as const,
		action: 'user.registration_attempted',
		outcome: 'failure' as const,
		...(event.ip === undefined ? {} : { ip: event.ip }),
		...(event.userAgent === undefined ? {} : { userAgent: event.userAgent.slice(0, 512) }),
		details: { reason: 'not_invited' },
	};
}

/** SEC-AUTH-04: an attempt that a limit refused; the typed e-mail is not recorded. */
export function limitAudit(event: LimitEvent) {
	return {
		realmId: event.realmId,
		actorType: 'user' as const,
		action: 'user.rate_limited',
		outcome: 'failure' as const,
		...(event.ip === undefined ? {} : { ip: event.ip }),
		...(event.userAgent === undefined ? {} : { userAgent: event.userAgent.slice(0, 512) }),
		details: {
			limit: event.limit,
			...(event.challenged === undefined ? {} : { challenged: event.challenged }),
			...(event.clientId === undefined ? {} : { client_id: event.clientId }),
			...(event.headless === undefined ? {} : { headless: event.headless }),
		},
	};
}

export async function createOidcRuntime(
	config: OidcRuntimeConfig,
	logger: Logger,
): Promise<OidcRuntime> {
	const blocklist = loadCommonPasswords();
	const keyring = loadKeyringFile(config.kekFile);
	const database = createDatabase(config.database, {
		applicationName: 'vrata-idp',
		onConnectionError: (error) => {
			logger.warn({ err: error }, 'database connection lost');
		},
	});
	const { db } = database;
	const adapterFor =
		(realmId: string): AdapterFactory =>
		(model) => {
			const store = createOidcPayloadStore(db, keyring, realmId, model);
			// Not a grant: a form sent twice is nothing to report (headless/auth-session.ts).
			if (model === AUTH_SESSION_MODEL) return store;
			return refuseLostConsumeRace(store, (lost) => {
				void appendAuditEvent(db, {
					realmId,
					actorType: 'system',
					action: 'token.reuse_detected',
					outcome: 'failure',
					details: { model: lost, parallel: true, grant_revoked: true },
				}).catch((error: unknown) => {
					logger.error({ err: error }, 'audit of a parallel token reuse failed');
				});
			});
		};
	const objects = createObjectStore(config.storage, config.vrataEnv);
	const avatars = createAvatars(objects);
	const invalidations = connectInvalidations(config.valkey, logger);
	const registry = createProviderRegistry({
		invalidations,
		// The bound for when no message comes: Valkey or the worker is away.
		maxAgeMs: REALM_CACHE_MAX_AGE_MS,
		minAgeMs: REALM_CACHE_MIN_AGE_MS,
		load: createRealmLoader({
			publicAuthUrl: config.publicAuthUrl,
			cookieKeys: config.cookieKeys.map((key) => key.reveal()),
			consoleRegistration: config.consoleRegistration,
			findRealm: (slug) => findRealmBySlug(db, slug),
			ensureKeys: (realmId) => ensureSigningKeys(db, keyring, realmId),
			loadKeys: (realmId) => loadSigningKeys(db, keyring, realmId),
			adapterFor,
			findClient: (realmId, clientId) => findClient(db, keyring, realmId, clientId),
			findAccount: (realmId, sub) => findAccount(db, realmId, sub),
			findRoles: (realmId, sub) => findRoleNames(db, realmId, sub),
			hasTotp: (realmId, userId) => hasConfirmedTotp(db, realmId, userId),
			auditSignOut: (realmId, event) => appendAuditEvent(db, signOutAudit(realmId, event)),
			auditTokenReuse: (realmId, event) =>
				appendAuditEvent(db, tokenReuseAudit(realmId, event)),
			reportError: (error) => {
				logger.error({ err: error }, 'oidc provider error');
			},
		}),
	});
	const counters = connectCounters(config.valkey, logger);
	const passwords = await createPasswordAuthenticator({
		findLogin: (realmId, email) => findPasswordLogin(db, realmId, email),
		currentHash: (realmId, userId) => currentPasswordHash(db, realmId, userId),
		rehash: (realmId, userId, checkedHash, hash) =>
			updatePasswordHash(db, realmId, userId, checkedHash, hash),
	});
	return {
		registry,
		publicAuthUrl: config.publicAuthUrl,
		avatars: {
			// The public route asks the database first: made-up names never reach the storage.
			read: async (realmId, name) =>
				isAvatarName(name) && (await isUserAvatar(db, realmId, name))
					? avatars.read(realmId, name)
					: undefined,
		},
		health: [dependencyCheck('database', () => database.ping())],
		interaction: {
			passwords,
			passwordWork: createWorkLimiter(PASSWORD_WORK),
			registration: createRegistration({
				blocklist,
				register: (input) => registerUser(db, input),
				isInvited: (email) => isInvited(db, email),
				refused: (event) => appendAuditEvent(db, uninvitedAudit(event)),
			}),
			limits: createAttemptLimits(counters.counter),
			challenges: createChallenges(
				config.cookieKeys.map((key) => key.reveal()),
				counters.counter,
			),
			limited: (event) => appendAuditEvent(db, limitAudit(event)),
			emailVerification: await createEmailVerification({
				verify: (realmId, token, checkPassword, request) =>
					verifyEmail(db, realmId, token, checkPassword, request),
			}),
			totp: createTotpService({
				start: (realmId, userId, secret, signedInAt) =>
					startTotpEnrollment(db, keyring, realmId, userId, secret, signedInAt),
				attempt: (realmId, userId, code, signedInAt, request) =>
					attemptTotp(db, keyring, realmId, userId, code, signedInAt, { request }),
				accountLabel: async (realmId, userId) =>
					(await findAccount(db, realmId, userId))?.email,
			}),
			passwordReset: createPasswordReset({
				blocklist,
				request: (realmId, email, request) =>
					requestPasswordReset(db, realmId, email, request),
				complete: (realmId, token, choose, request) =>
					completePasswordReset(db, realmId, token, choose, request),
			}),
			login: (event) =>
				db.transaction(async (tx) => {
					if (event.outcome === 'success' && event.userId !== undefined) {
						await recordLogin(tx, event.realmId, event.userId);
					}
					await appendAuditEvent(tx, loginAudit(event));
				}),
		},
		async close() {
			registry.close();
			invalidations.close();
			counters.close();
			await objects.close();
			await database.close();
		},
	};
}
