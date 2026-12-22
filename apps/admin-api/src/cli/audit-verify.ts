// SPDX-License-Identifier: Apache-2.0
// `vrata audit verify` (B1.4, SEC-DATA-05): checks every realm's audit hash chain and prints
// one JSON line per realm. The `head` hash is what gets compared with exported anchors.

import type { RealmChainReport } from '@vrata/db';

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Formats the reports and returns the process exit code: 0 when every chain is intact. */
export function reportAuditChains(
  reports: readonly RealmChainReport[],
  write: (line: string) => void,
): number {
  let broken = 0;
  for (const { realm, result } of reports) {
    if (result.ok) {
      write(
        JSON.stringify({
          realm,
          status: 'ok',
          events: result.events,
          head: result.head === null ? null : hex(result.head),
        }),
      );
    } else {
      broken += 1;
      write(
        JSON.stringify({
          realm,
          status: 'broken',
          chainSeq: result.chainSeq.toString(),
          reason: result.reason,
        }),
      );
    }
  }
  return broken === 0 ? 0 : 1;
}
