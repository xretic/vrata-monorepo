// SPDX-License-Identifier: Apache-2.0
// Audit queries for admin-api (B1.20): newest first, keyset pagination by id, optional filters.
// Read-only: vrata_admin may insert and select audit events but never change them.

import { and, desc, eq, lt } from 'drizzle-orm';
import { auditEvents } from '../schema/index.js';
import type { Database } from './audit.js';

export interface AuditQuery {
  readonly limit: number;
  /** Events with a smaller id than this one (the previous page's last id). */
  readonly before?: bigint;
  readonly action?: string;
  readonly targetType?: string;
  readonly targetId?: string;
  readonly actorId?: string;
}

export interface AuditRecord {
  readonly id: string;
  readonly occurredAt: Date;
  readonly actorType: string;
  readonly actorId: string | null;
  readonly action: string;
  readonly targetType: string | null;
  readonly targetId: string | null;
  readonly ip: string | null;
  readonly userAgent: string | null;
  readonly requestId: string | null;
  readonly outcome: string;
  readonly details: unknown;
}

export async function queryAuditEvents(
  db: Database,
  realmId: string,
  query: AuditQuery,
): Promise<readonly AuditRecord[]> {
  const rows = await db
    .select({
      id: auditEvents.id,
      occurredAt: auditEvents.occurredAt,
      actorType: auditEvents.actorType,
      actorId: auditEvents.actorId,
      action: auditEvents.action,
      targetType: auditEvents.targetType,
      targetId: auditEvents.targetId,
      ip: auditEvents.ip,
      userAgent: auditEvents.userAgent,
      requestId: auditEvents.requestId,
      outcome: auditEvents.outcome,
      details: auditEvents.details,
    })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.realmId, realmId),
        query.before === undefined ? undefined : lt(auditEvents.id, query.before),
        query.action === undefined ? undefined : eq(auditEvents.action, query.action),
        query.targetType === undefined ? undefined : eq(auditEvents.targetType, query.targetType),
        query.targetId === undefined ? undefined : eq(auditEvents.targetId, query.targetId),
        query.actorId === undefined ? undefined : eq(auditEvents.actorId, query.actorId),
      ),
    )
    .orderBy(desc(auditEvents.id))
    .limit(query.limit);
  return Object.freeze(rows.map((row) => Object.freeze({ ...row, id: row.id.toString() })));
}
