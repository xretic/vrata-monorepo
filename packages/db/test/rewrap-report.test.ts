// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import type { KekUse } from '../src/repositories/rewrap.js';
import { runRewrap } from '../src/rewrap-report.js';

const use = (kekId: string, rows = 3): KekUse => ({ secret: 'signing_keys.x', kekId, rows });

async function run(args: readonly string[], uses: readonly KekUse[]) {
  const lines: string[] = [];
  const rewrap = vi.fn(() =>
    Promise.resolve([{ secret: 'signing_keys.x', rewrapped: 3, unreadable: 1 }]),
  );
  const code = await runRewrap(args, {
    keyring: { currentKekId: 'new', has: (id: string) => id === 'new' || id === 'old' },
    use: () => Promise.resolve(uses),
    rewrap,
    out: (line) => lines.push(line),
    err: (line) => lines.push(`err ${line}`),
  });
  return { code, text: lines.join('\n'), applied: rewrap.mock.calls.length };
}

describe('runRewrap', () => {
  it('changes nothing without --apply, and says what to do first', async () => {
    const { code, text, applied } = await run([], [use('new'), use('old')]);
    expect([code, applied]).toEqual([1, 0]);
    expect(text).toContain('Restart idp and admin-api with the new file first');
  });

  it('says when the old key can go', async () => {
    const { code, text } = await run([], [use('new')]);
    expect(code).toBe(0);
    expect(text).toContain('the older lines of the KEK file can go');
  });

  it('applies, and does not claim success while something is left', async () => {
    const { code, text, applied } = await run(['--apply'], [use('new'), use('old', 1)]);
    expect([code, applied]).toEqual([1, 1]);
    expect(text).toContain('signing_keys.x: 3 encrypted again, 1 not readable');
    expect(text).toContain('1 value(s) still use an old KEK');
    expect(text).not.toContain('can go');
  });

  it('warns about a KEK that was removed too early', async () => {
    const { code, text } = await run([], [use('gone', 2)]);
    expect(code).toBe(1);
    expect(text).toContain('NOT IN THE KEK FILE');
    expect(text).toContain('err 2 value(s) need a KEK that is not in the file');
  });

  it.each([[['--aply']], [['--apply', '--apply']], [['x']]])('refuses %j', async (args) => {
    const { code, applied } = await run(args, []);
    expect([code, applied]).toEqual([2, 0]);
  });
});
