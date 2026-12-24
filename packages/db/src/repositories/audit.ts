// SPDX-License-Identifier: Apache-2.0
// Audit log writer and chain verifier (B1.4, SEC-DATA-05). The database computes the chain
// (migration 0001); this module only inserts, and independently recomputes every hash with
// @vrata/crypto when verifying.

import { isIP } from 'node:net';
import { safeEqual, sha256 } from '@vrata/crypto';
import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { auditEvents, realms } from '../schema/index.js';

/** Any Drizzle PostgreSQL database (node-postgres in services, PGlite in tests). */
export type Database = PgDatabase<PgQueryResultHKT>;

export type AuditActorType = 'user' | 'admin' | 'client' | 'system';
export type AuditOutcome = 'success' | 'failure';

export interface AuditEventInput {
  readonly realmId: string;
  readonly actorType: AuditActorType;
  readonly actorId?: string;
  /** Dotted name, for example `user.login` or `client.secret_rotated`. */
  readonly action: string;
  readonly targetType?: string;
  readonly targetId?: string;
  readonly ip?: string;
  readonly userAgent?: string;
  readonly requestId?: string;
  readonly outcome: AuditOutcome;
  /** Non-sensitive context only: never secrets, tokens or passwords (SEC-DATA-03). */
  readonly details?: Readonly<Record<string, unknown>>;
}

/**
 * The address as the `inet` column takes it. A link-local peer carries a zone (`fe80::1%eth0`)
 * and a forwarded header can hold any text: neither may fail the sign-in being audited.
 */
function inetOrNull(ip: string | undefined): string | null {
  const address = ip?.split('%', 1)[0];
  return address !== undefined && isIP(address) !== 0 ? address : null;
}

/**
 * Appends one event. Must run in the same transaction as the change it records. Does not read
 * anything back: the idp and worker roles may insert but not select.
 */
export async function appendAuditEvent(db: Database, event: AuditEventInput): Promise<void> {
  await db.insert(auditEvents).values({
    realmId: event.realmId,
    actorType: event.actorType,
    actorId: event.actorId ?? null,
    action: event.action,
    targetType: event.targetType ?? null,
    targetId: event.targetId ?? null,
    ip: inetOrNull(event.ip),
    userAgent: event.userAgent ?? null,
    requestId: event.requestId ?? null,
    outcome: event.outcome,
    details: event.details ?? {},
  });
}

export type ChainBreak =
  | 'sequence_gap'
  | 'broken_link'
  | 'hash_mismatch'
  /** The event an anchor was taken from has another hash now, or is gone. */
  | 'anchor_mismatch'
  | 'anchor_missing';

/** The end of a realm's chain at some moment, kept outside the database. */
export interface AuditAnchor {
  /** Slug. */
  readonly realm: string;
  /** Number of events, which is also the `chain_seq` of the last one. */
  readonly events: number;
  /** Hash of that event. */
  readonly head: Uint8Array;
}

/**
 * The end of every chain that has events. One index lookup per realm, however long the log is
 * (`distinct on` would read all of it).
 */
export async function auditHeads(db: Database): Promise<readonly AuditAnchor[]> {
  const last = db
    .select({ chainSeq: auditEvents.chainSeq, hash: auditEvents.hash })
    .from(auditEvents)
    .where(eq(auditEvents.realmId, realms.id))
    .orderBy(desc(auditEvents.chainSeq))
    .limit(1)
    .as('last');
  const rows = await db
    .select({ realm: realms.slug, chainSeq: last.chainSeq, head: last.hash })
    .from(realms)
    .innerJoinLateral(last, sql`true`)
    .orderBy(asc(realms.slug));
  return rows.map(({ realm, chainSeq, head }) => ({ realm, events: Number(chainSeq), head }));
}

export type ChainResult =
  | {
      readonly ok: true;
      readonly events: number;
      /** Hash of the last event, to compare with an exported anchor; null for an empty chain. */
      readonly head: Uint8Array | null;
    }
  | { readonly ok: false; readonly chainSeq: bigint; readonly reason: ChainBreak };

const EMPTY = new Uint8Array(0);

function concat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const joined = new Uint8Array(left.length + right.length);
  joined.set(left, 0);
  joined.set(right, left.length);
  return joined;
}

function sameLink(stored: Uint8Array | null, expected: Uint8Array | null): boolean {
  if (stored === null || expected === null) return stored === expected;
  return safeEqual(stored, expected);
}

/**
 * Walks a realm's chain in order and recomputes every hash. Detects an edited row
 * (`hash_mismatch`), a row whose hash was recomputed after editing (`broken_link` on the next
 * row) and a deleted row in the middle (`sequence_gap`). Deleting the newest rows, or rewriting
 * the whole tail, is detected only with `anchors` taken before.
 */
export async function verifyAuditChain(
  db: Database,
  realmId: string,
  options: {
    readonly batchSize?: number;
    readonly anchors?: readonly Pick<AuditAnchor, 'events' | 'head'>[];
  } = {},
): Promise<ChainResult> {
  const batchSize = options.batchSize ?? 1_000;
  const anchors = Map.groupBy(options.anchors ?? [], (anchor) => BigInt(anchor.events));
  let expectedSeq = 1n;
  let previous: Uint8Array | null = null;
  let events = 0;
  for (;;) {
    const rows = await db
      .select({
        chainSeq: auditEvents.chainSeq,
        prevHash: auditEvents.prevHash,
        hash: auditEvents.hash,
        canonical: sql<Uint8Array>`vrata.audit_canonical(audit_events)`.mapWith(auditEvents.hash),
      })
      .from(auditEvents)
      .where(and(eq(auditEvents.realmId, realmId), gte(auditEvents.chainSeq, expectedSeq)))
      .orderBy(asc(auditEvents.chainSeq))
      .limit(batchSize);
    if (rows.length === 0) {
      const cut = [...anchors.keys()].filter((seq) => seq >= expectedSeq);
      return cut.length === 0
        ? { ok: true, events, head: previous }
        : { ok: false, chainSeq: expectedSeq, reason: 'anchor_missing' };
    }
    for (const row of rows) {
      if (row.chainSeq !== expectedSeq) {
        return { ok: false, chainSeq: expectedSeq, reason: 'sequence_gap' };
      }
      if (!sameLink(row.prevHash, previous)) {
        return { ok: false, chainSeq: row.chainSeq, reason: 'broken_link' };
      }
      if (!safeEqual(sha256(concat(previous ?? EMPTY, row.canonical)), row.hash)) {
        return { ok: false, chainSeq: row.chainSeq, reason: 'hash_mismatch' };
      }
      if (anchors.get(row.chainSeq)?.some((anchor) => !safeEqual(anchor.head, row.hash)) === true) {
        return { ok: false, chainSeq: row.chainSeq, reason: 'anchor_mismatch' };
      }
      previous = row.hash;
      expectedSeq += 1n;
      events += 1;
    }
  }
}

export interface RealmChainReport {
  readonly realm: string;
  readonly result: ChainResult;
}

/** Verifies every realm's chain, for `vrata audit verify`. */
export async function verifyAllAuditChains(
  db: Database,
  anchors: readonly AuditAnchor[] = [],
): Promise<RealmChainReport[]> {
  const byRealm = Map.groupBy(anchors, (anchor) => anchor.realm);
  const all = await db
    .select({ id: realms.id, slug: realms.slug })
    .from(realms)
    .orderBy(asc(realms.slug));
  const reports: RealmChainReport[] = [];
  for (const realm of all) {
    const own = byRealm.get(realm.slug) ?? [];
    byRealm.delete(realm.slug);
    reports.push({
      realm: realm.slug,
      result: await verifyAuditChain(db, realm.id, { anchors: own }),
    });
  }
  // A whole realm with its log is gone.
  for (const realm of byRealm.keys()) {
    reports.push({ realm, result: { ok: false, chainSeq: 1n, reason: 'anchor_missing' } });
  }
  return reports;
}
