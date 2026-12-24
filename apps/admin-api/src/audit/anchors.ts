// SPDX-License-Identifier: Apache-2.0
// Anchors of the audit log (SEC-DATA-05). The hash chain shows an edited event, but not that the
// newest ones were cut off or written anew by somebody who controls the database. So admin-api logs
// the end of every chain regularly; `vrata audit verify --anchors` compares the log of the past with
// the database of today. That helps only if the logs are kept somewhere else.

import type { AuditAnchor } from '@vrata/db';
import type { Logger } from '@vrata/logger';
import { z } from 'zod';

const EVERY_MS = 60 * 60_000;
const MESSAGE = 'audit anchor';

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

export interface AnchorDeps {
  readonly heads: () => Promise<readonly AuditAnchor[]>;
  readonly logger: Logger;
  readonly everyMs?: number;
}

/** Logs the anchors now and then every hour. Returns a function that stops it. */
export function startAuditAnchors({
  heads,
  logger,
  everyMs = EVERY_MS,
}: AnchorDeps): () => Promise<void> {
  const log = async (): Promise<void> => {
    try {
      for (const { realm, events, head } of await heads()) {
        logger.info({ realm, events, head: hex(head) }, MESSAGE);
      }
    } catch (error) {
      logger.warn({ err: error }, 'audit anchors could not be read');
    }
  };
  let running = log();
  const timer = setInterval(() => {
    running = running.then(log);
  }, everyMs);
  // Not a reason to keep the process alive.
  timer.unref();
  return async () => {
    clearInterval(timer);
    await running;
  };
}

/** A line of the log above, or of the output of `vrata audit verify`. */
const line = z.object({
  realm: z.string().min(1).max(64),
  events: z.int().min(1),
  head: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * The anchors among JSON lines. Everything else is skipped: a log has many lines, and
 * `docker compose logs` writes the name of the container in front of each. Takes them one by one,
 * because the log of a year does not fit into memory.
 */
export async function parseAnchors(
  lines: Iterable<string> | AsyncIterable<string>,
): Promise<AuditAnchor[]> {
  const found: AuditAnchor[] = [];
  for await (const raw of lines) {
    const start = raw.indexOf('{');
    if (start < 0) continue;
    let value: unknown;
    try {
      value = JSON.parse(raw.slice(start));
    } catch {
      continue;
    }
    const parsed = line.safeParse(value);
    if (!parsed.success) continue;
    const { realm, events, head } = parsed.data;
    found.push({ realm, events, head: new Uint8Array(Buffer.from(head, 'hex')) });
  }
  return found;
}
