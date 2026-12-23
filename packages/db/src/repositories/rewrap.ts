// SPDX-License-Identifier: Apache-2.0
// Moves every stored secret to the newest KEK (docs/security/kek-rotation.md). New writes use the
// newest key by themselves; this is for what was written before. Each value is decrypted and
// encrypted again with a new data key, because whoever had the old KEK may know the old data key.
// Runs as vrata_owner while the services work: a row is replaced only if it is still the one read.

import { decrypt, DecryptionError, encrypt, type AadParts, type Keyring } from '@vrata/crypto';
import { and, asc, eq, ne, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { oidcClients, oidcPayloads, signingKeys, totpCredentials } from '../schema/index.js';
import type { Database } from './audit.js';
import { clientSecretAad } from './client-admin.js';
import { oidcPayloadAad } from './oidc-payloads.js';
import { signingKeyAad } from './signing-keys.js';
import { totpSecretAad } from './totp.js';

interface StoredSecret {
  readonly name: string;
  readonly table: PgTable;
  readonly column: PgColumn;
  /** Primary key, in index order. */
  readonly key: readonly PgColumn[];
  readonly aad: (...key: string[]) => AadParts;
}

const secret = <const K extends readonly PgColumn[]>(
  name: string,
  table: PgTable,
  column: PgColumn,
  key: K,
  aad: (...key: { [I in keyof K]: string }) => AadParts,
): StoredSecret => ({ name, table, column, key, aad: aad as StoredSecret['aad'] });

/** Every `*_enc` column; rewrap.test.ts compares the list with the schema. */
export const STORED_SECRETS: readonly StoredSecret[] = [
  secret(
    'oidc_clients.secret_enc',
    oidcClients,
    oidcClients.secretEnc,
    [oidcClients.id],
    clientSecretAad,
  ),
  secret(
    'signing_keys.private_jwk_enc',
    signingKeys,
    signingKeys.privateJwkEnc,
    [signingKeys.kid],
    signingKeyAad,
  ),
  secret(
    'totp_credentials.secret_enc',
    totpCredentials,
    totpCredentials.secretEnc,
    [totpCredentials.id],
    totpSecretAad,
  ),
  secret(
    'oidc_payloads.payload_enc',
    oidcPayloads,
    oidcPayloads.payloadEnc,
    [oidcPayloads.realmId, oidcPayloads.type, oidcPayloads.id],
    oidcPayloadAad,
  ),
];

/** The KEK id in the header of an envelope (docs/security/cryptography.md), as hex. */
const kekIdOf = (column: PgColumn): SQL<string> =>
  sql<string>`encode(substring(${column} from 2 for 16), 'hex')`;

export interface KekUse {
  readonly secret: string;
  readonly kekId: string;
  readonly rows: number;
}

/** How many values of each kind are encrypted with which KEK. */
export async function kekUse(db: Database): Promise<readonly KekUse[]> {
  const uses: KekUse[] = [];
  for (const { name, table, column } of STORED_SECRETS) {
    const kekId = kekIdOf(column);
    const rows = await db
      .select({ kekId, rows: sql<number>`count(*)::int` })
      .from(table)
      .where(sql`${column} is not null`)
      .groupBy(kekId)
      .orderBy(kekId);
    uses.push(...rows.map((row) => ({ secret: name, ...row })));
  }
  return uses;
}

export interface RewrapResult {
  readonly secret: string;
  readonly rewrapped: number;
  /** Not decryptable: its KEK is not in the file, or the value was tampered with. Left as it is. */
  readonly unreadable: number;
}

/** Re-encrypts what does not use the newest KEK yet. Can be stopped and run again at any time. */
export async function rewrapSecrets(
  db: Database,
  keyring: Keyring,
  options: { readonly batchSize?: number } = {},
): Promise<readonly RewrapResult[]> {
  const results: RewrapResult[] = [];
  for (const stored of STORED_SECRETS) {
    results.push({
      secret: stored.name,
      ...(await rewrapColumn(db, keyring, stored, options.batchSize ?? 500)),
    });
  }
  return results;
}

async function rewrapColumn(
  db: Database,
  keyring: Keyring,
  { table, column, key, aad }: StoredSecret,
  batchSize: number,
): Promise<{ readonly rewrapped: number; readonly unreadable: number }> {
  const tuple = (parts: readonly (PgColumn | string)[]) =>
    sql`(${sql.join(
      parts.map((part) => sql`${part}`),
      sql`, `,
    )})`;
  // One JSON array instead of one selected field per key column: their number differs.
  const keyJson = sql<string[]>`json_build_array(${sql.join([...key], sql`, `)})`;
  let after: readonly string[] | undefined;
  let rewrapped = 0;
  let unreadable = 0;
  for (;;) {
    // By key, not "whatever is left": a value that cannot be read must not come up again.
    const rows = await db
      .select({ key: keyJson, value: column })
      .from(table)
      .where(
        and(
          sql`${column} is not null`,
          ne(kekIdOf(column), keyring.currentKekId),
          after === undefined ? undefined : sql`${tuple(key)} > ${tuple(after)}`,
        ),
      )
      .orderBy(...key.map((part) => asc(part)))
      .limit(batchSize);
    for (const row of rows) {
      const value = row.value as Uint8Array;
      const record = aad(...row.key);
      let plaintext: Uint8Array;
      try {
        plaintext = decrypt(keyring, value, record);
      } catch (error) {
        if (!(error instanceof DecryptionError)) throw error;
        unreadable += 1;
        continue;
      }
      const updated = await db
        .update(table)
        .set({ [propertyOf(table, column)]: encrypt(keyring, plaintext, record) })
        // A service may have replaced or deleted the row since: then there is nothing to do.
        .where(and(...key.map((part, index) => eq(part, row.key[index])), eq(column, value)))
        .returning({ done: sql`1` });
      rewrapped += updated.length;
    }
    after = rows.at(-1)?.key;
    if (rows.length < batchSize) return { rewrapped, unreadable };
  }
}

/** Drizzle's `set` wants the property name of a column, not its SQL name. */
function propertyOf(table: PgTable, column: PgColumn): string {
  const found = Object.entries(table).find(([, value]) => value === column);
  if (found === undefined) throw new Error(`${column.name} is not a column of its table`);
  return found[0];
}
