// SPDX-License-Identifier: Apache-2.0
// Development data (B1.3): the `system` and `default` realms, the clients of the console and the
// demo app, and two users. Idempotent: a second run brings the clients in line with the
// configuration and leaves everything else as it is. Runs as vrata_owner, never in production
// (seedConfig refuses).

import { encrypt, hashPassword, randomToken, type Keyring } from '@vrata/crypto';
import { and, eq, sql } from 'drizzle-orm';
import { oidcClients, passwordCredentials, realms, users } from '../schema/index.js';
import { appendAuditEvent, type Database } from './audit.js';
import { SYSTEM_REALM } from './bootstrap.js';
import { clientMetadata, clientSecretAad } from './client-admin.js';

export interface DevSeedInput {
  readonly consoleUrl: string;
  readonly demoUrl: string;
  /** Plain client secrets, as the apps have them in their secret files. */
  readonly consoleSecret: string;
  readonly demoSecret: string;
  /** Give the users new passwords although they exist. */
  readonly newPasswords?: boolean;
}

export interface SeededUser {
  readonly email: string;
  /** Known only when it was set in this run: the database has just the hash. */
  readonly password: string | undefined;
}

/** Open registration, so that sign-up can be tried out. */
const DEFAULT_REALM = {
  slug: 'default',
  displayName: 'Default',
  settings: { registration: { enabled: true } },
};

const DEV_USERS = [
  { email: 'alice@example.test', displayName: 'Alice' },
  { email: 'bob@example.test', displayName: 'Bob' },
];

export async function seedDevelopment(
  db: Database,
  keyring: Keyring,
  input: DevSeedInput,
): Promise<{ readonly users: readonly SeededUser[] }> {
  // argon2 before the transaction: it holds locks.
  const prepared = await Promise.all(
    DEV_USERS.map(async (user) => {
      const password = randomToken();
      return { ...user, password, hash: await hashPassword(password) };
    }),
  );
  return db.transaction(async (tx) => {
    await tx
      .insert(realms)
      .values([SYSTEM_REALM, DEFAULT_REALM])
      .onConflictDoNothing({ target: realms.slug });
    const system = await realmId(tx, SYSTEM_REALM.slug);
    const standard = await realmId(tx, DEFAULT_REALM.slug);

    await putClient(tx, keyring, system, {
      clientId: 'console',
      name: 'Vrata Console',
      url: input.consoleUrl,
      secret: input.consoleSecret,
      firstParty: true,
    });
    // Third-party, like the applications it stands for: signing in shows the consent screen.
    await putClient(tx, keyring, standard, {
      clientId: 'demo-rp',
      name: 'Demo app',
      url: input.demoUrl,
      secret: input.demoSecret,
      firstParty: false,
    });

    const seeded: SeededUser[] = [];
    for (const user of prepared) {
      const isNew = await putUser(tx, standard, user, input.newPasswords === true);
      seeded.push({ email: user.email, password: isNew ? user.password : undefined });
    }
    for (const id of [system, standard]) {
      await appendAuditEvent(tx, {
        realmId: id,
        actorType: 'system',
        actorId: 'seed',
        action: 'dev.seeded',
        outcome: 'success',
      });
    }
    return { users: seeded };
  });
}

async function realmId(tx: Database, slug: string): Promise<string> {
  const [realm] = await tx.select({ id: realms.id }).from(realms).where(eq(realms.slug, slug));
  if (realm === undefined) throw new Error(`seed: realm ${slug} is missing after the insert`);
  return realm.id;
}

interface SeedClient {
  readonly clientId: string;
  readonly name: string;
  /** Origin of the app; both use the same paths. */
  readonly url: string;
  readonly secret: string;
  readonly firstParty: boolean;
}

/** Writes the client as configured, whatever a run with other URLs or secrets left behind. */
async function putClient(
  tx: Database,
  keyring: Keyring,
  realm: string,
  client: SeedClient,
): Promise<void> {
  const values = {
    metadata: clientMetadata(
      {
        name: client.name,
        redirectUris: [`${client.url}/auth/callback`],
        postLogoutRedirectUris: [`${client.url}/`],
        grantTypes: ['authorization_code', 'refresh_token'],
      },
      'confidential',
    ),
    secretEnc: encrypt(
      keyring,
      new TextEncoder().encode(client.secret),
      clientSecretAad(client.clientId),
    ),
    firstParty: client.firstParty,
  };
  const [written] = await tx
    .insert(oidcClients)
    .values({ id: client.clientId, realmId: realm, ...values })
    .onConflictDoUpdate({
      target: oidcClients.id,
      set: { ...values, updatedAt: sql`now()` },
      // Client IDs are unique across realms: never take over somebody else's.
      setWhere: eq(oidcClients.realmId, realm),
    })
    .returning({ id: oidcClients.id });
  if (written === undefined) {
    throw new Error(`seed: client ${client.clientId} already exists in another realm`);
  }
}

/** Creates the user with a verified address; true when the password was set. */
async function putUser(
  tx: Database,
  realm: string,
  user: { readonly email: string; readonly displayName: string; readonly hash: string },
  newPassword: boolean,
): Promise<boolean> {
  const { email, displayName, hash } = user;
  const [created] = await tx
    .insert(users)
    .values({ realmId: realm, email, displayName, emailVerifiedAt: sql`now()` })
    .onConflictDoNothing()
    .returning({ id: users.id });
  if (created === undefined && !newPassword) return false;
  const [target] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.realmId, realm), eq(users.email, email)));
  if (target === undefined) throw new Error('seed: user is missing after the insert');
  await tx
    .insert(passwordCredentials)
    .values({ realmId: realm, userId: target.id, hash })
    .onConflictDoUpdate({
      target: passwordCredentials.userId,
      set: { hash, updatedAt: sql`now()` },
    });
  return true;
}
