// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { reportAuditChains } from './audit-verify.js';

describe('reportAuditChains', () => {
  it('SEC-DATA-05: prints one JSON line per realm and exits 0 when every chain is intact', () => {
    const lines: string[] = [];
    const code = reportAuditChains(
      [
        { realm: 'default', result: { ok: true, events: 0, head: null } },
        { realm: 'system', result: { ok: true, events: 2, head: new Uint8Array([0, 15, 255]) } },
      ],
      (line) => lines.push(line),
    );
    expect(code).toBe(0);
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      { realm: 'default', status: 'ok', events: 0, head: null },
      { realm: 'system', status: 'ok', events: 2, head: '000fff' },
    ]);
  });

  it('SEC-DATA-05: exits 1 and names the break when any chain is broken', () => {
    const lines: string[] = [];
    const code = reportAuditChains(
      [
        { realm: 'default', result: { ok: false, chainSeq: 42n, reason: 'hash_mismatch' } },
        { realm: 'system', result: { ok: true, events: 1, head: new Uint8Array([1]) } },
      ],
      (line) => lines.push(line),
    );
    expect(code).toBe(1);
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      realm: 'default',
      status: 'broken',
      chainSeq: '42',
      reason: 'hash_mismatch',
    });
  });
});
