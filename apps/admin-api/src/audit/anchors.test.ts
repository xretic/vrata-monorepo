// SPDX-License-Identifier: Apache-2.0
import { createInterface } from 'node:readline';
import { Readable, Writable } from 'node:stream';
import type { AuditAnchor } from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportAuditChains } from '../cli/audit-verify.js';
import { parseAnchors, startAuditAnchors } from './anchors.js';

const anchor = (realm: string, events: number, byte = 7): AuditAnchor => ({
  realm,
  events,
  head: new Uint8Array(32).fill(byte),
});

function memoryLogger() {
  const lines: string[] = [];
  const logger = createLogger({
    service: 'admin-api-test',
    level: 'info',
    destination: new Writable({
      write: (chunk: Buffer, _encoding, done) => {
        lines.push(chunk.toString('utf8'));
        done();
      },
    }),
  });
  return { logger, text: () => lines.join(''), lines };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('SEC-DATA-05: audit anchors', () => {
  it('are logged at start and every hour, and can be read back from the log', async () => {
    vi.useFakeTimers();
    const { logger, lines } = memoryLogger();
    let events = 3;
    const stop = startAuditAnchors({
      heads: () => Promise.resolve([anchor('default', events), anchor('system', 9, 255)]),
      logger,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(await parseAnchors(lines)).toEqual([anchor('default', 3), anchor('system', 9, 255)]);
    events = 5;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect((await parseAnchors(lines)).map((entry) => entry.events)).toEqual([3, 9, 5, 9]);
    await stop();
    await vi.advanceTimersByTimeAsync(5 * 60 * 60_000);
    expect(await parseAnchors(lines)).toHaveLength(4);
  });

  it('do not stop the service when the database is down, and come back', async () => {
    vi.useFakeTimers();
    const { logger, text, lines } = memoryLogger();
    const heads = vi.fn(() => Promise.resolve([anchor('default', 1)]));
    heads.mockRejectedValueOnce(new Error('database down'));
    const stop = startAuditAnchors({ heads, logger, everyMs: 1_000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(text()).toContain('audit anchors could not be read');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await parseAnchors(lines)).toHaveLength(1);
    await stop();
  });
});

describe('parseAnchors', () => {
  const head = 'ab'.repeat(32);

  it('finds anchors in container logs and skips everything else', async () => {
    const text = [
      `admin-api-1  | {"level":"info","realm":"default","events":2,"head":"${head}","msg":"audit anchor"}`,
      'admin-api-1  | {"level":"info","msg":"admin-api started"}',
      'plain text',
      '{"realm":"default","events":2',
      `{"realm":"default","events":0,"head":"${head}"}`,
      `{"realm":"default","events":2,"head":"${head.slice(2)}"}`,
      `{"realm":"default","events":2.5,"head":"${head}"}`,
      '',
    ].join('\r\n');
    expect(await parseAnchors(createInterface({ input: Readable.from([text]) }))).toEqual([
      { realm: 'default', events: 2, head: new Uint8Array(32).fill(0xab) },
    ]);
  });

  it('also reads what `vrata audit verify` printed before', async () => {
    const lines: string[] = [];
    const { events, head: bytes } = anchor('system', 4);
    reportAuditChains([{ realm: 'system', result: { ok: true, events, head: bytes } }], (out) =>
      lines.push(out),
    );
    expect(await parseAnchors(lines)).toEqual([anchor('system', 4)]);
  });
});
