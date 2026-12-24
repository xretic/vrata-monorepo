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
  hasConfirmedTotp,
  findRealmBySlug,
  loadSigningKeys,
  recordLogin,
  completePasswordReset,
  registerUser,
  startTotpEnrollment,
  attemptTotp,
  requestPasswordReset,
  updatePasswordHash,
  verifyEmail,
} from '@vrata/db';
import { createBlocklist } from '@vrata/domain';
import type { HealthContributor } from '@vrata/extensions';
import type { Logger } from '@vrata/logger';
import { dependencyCheck } from '@vrata/server';
import type { AdapterFactory } from 'oidc-provider';
import { createPasswordAuthenticator } from '../authn/password.js';
import { createWorkLimiter } from '../authn/work-limiter.js';
import { refuseLostConsumeRace } from './adapter.js';
import { createTotpService } from '../authn/totp.js';
import { createPasswordReset } from '../registration/password-reset.js';
import { createRegistration } from '../registration/registration.js';
import type { InteractionServices, LoginEvent } from '../interaction/services.js';
import type { SignedOut, TokenReuse } from './configuration.js';
import { createRealmLoader } from './realm-loader.js';
import { createProviderRegistry, type ProviderRegistry } from './registry.js';

export interface OidcRuntime {
  readonly registry: ProviderRegistry;
  readonly publicAuthUrl: string;
  readonly interaction?: InteractionServices;
  readonly health: readonly HealthContributor[];
  close(): Promise<void>;
}

/**
 * argon2id at 64 MiB per call: 4 at a time (256 MiB) and 32 waiting per instance; more get 503
 * until B1.12 rate limiting exists.
 */
const PASSWORD_WORK = Object.freeze({ concurrency: 4, queue: 32 });

/** How long a realm's provider is reused before it is built again from the database. */
const REALM_CACHE_MAX_AGE_MS = 60_000;

/** The configuration the OIDC layer reads. */
export type OidcRuntimeConfig = Pick<
  IdpConfig,
  'publicAuthUrl' | 'kekFile' | 'cookieKeys' | 'database'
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
    },
  };
}

export async function createOidcRuntime(
  config: OidcRuntimeConfig,
  logger: Logger,
): Promise<OidcRuntime> {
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
    (model) =>
      refuseLostConsumeRace(createOidcPayloadStore(db, keyring, realmId, model), (lost) => {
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
  const registry = createProviderRegistry({
    // No invalidation source yet (Valkey pub/sub): changes and key revocations apply within it.
    maxAgeMs: REALM_CACHE_MAX_AGE_MS,
    load: createRealmLoader({
      publicAuthUrl: config.publicAuthUrl,
      cookieKeys: config.cookieKeys.map((key) => key.reveal()),
      findRealm: (slug) => findRealmBySlug(db, slug),
      ensureKeys: (realmId) => ensureSigningKeys(db, keyring, realmId),
      loadKeys: (realmId) => loadSigningKeys(db, keyring, realmId),
      adapterFor,
      findClient: (realmId, clientId) => findClient(db, keyring, realmId, clientId),
      findAccount: (realmId, sub) => findAccount(db, realmId, sub),
      hasTotp: (realmId, userId) => hasConfirmedTotp(db, realmId, userId),
      auditSignOut: (realmId, event) => appendAuditEvent(db, signOutAudit(realmId, event)),
      auditTokenReuse: (realmId, event) => appendAuditEvent(db, tokenReuseAudit(realmId, event)),
      reportError: (error) => {
        logger.error({ err: error }, 'oidc provider error');
      },
    }),
  });
  // The breached-password list is not shipped yet (data source and licence undecided): until
  // then only the length policy applies.
  const blocklist = createBlocklist([]);
  const passwords = await createPasswordAuthenticator({
    findLogin: (realmId, email) => findPasswordLogin(db, realmId, email),
    currentHash: (realmId, userId) => currentPasswordHash(db, realmId, userId),
    rehash: (realmId, userId, checkedHash, hash) =>
      updatePasswordHash(db, realmId, userId, checkedHash, hash),
  });
  return {
    registry,
    publicAuthUrl: config.publicAuthUrl,
    health: [dependencyCheck('database', () => database.ping())],
    interaction: {
      passwords,
      passwordWork: createWorkLimiter(PASSWORD_WORK),
      registration: createRegistration({
        blocklist,
        register: (input) => registerUser(db, input),
      }),
      verifyEmail: (realmId, token) => verifyEmail(db, realmId, token),
      totp: createTotpService({
        start: (realmId, userId, secret, signedInAt) =>
          startTotpEnrollment(db, keyring, realmId, userId, secret, signedInAt),
        attempt: (realmId, userId, code, signedInAt, request) =>
          attemptTotp(db, keyring, realmId, userId, code, signedInAt, { request }),
        accountLabel: async (realmId, userId) => (await findAccount(db, realmId, userId))?.email,
      }),
      passwordReset: createPasswordReset({
        blocklist,
        request: (realmId, email) => requestPasswordReset(db, realmId, email),
        complete: (realmId, token, choose) => completePasswordReset(db, realmId, token, choose),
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
      await database.close();
    },
  };
}
