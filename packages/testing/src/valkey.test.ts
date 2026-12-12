// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dockerAvailable } from './docker.js';
import { startValkey, type TestValkey } from './valkey.js';

describe.skipIf(!dockerAvailable())('startValkey', () => {
  let valkey: TestValkey;
  beforeAll(async () => {
    valkey = await startValkey();
  });
  afterAll(() => valkey.stop());

  const answer = async (...args: string[]) => {
    const { stdout, stderr } = await valkey.command(...args);
    return `${stdout}${stderr}`.trim();
  };

  it('accepts keys under vrata: and refuses every other key', async () => {
    expect(await answer('SET', 'vrata:test', 'value')).toBe('OK');
    expect(await answer('GET', 'vrata:test')).toBe('value');
    for (const key of ['bull:queue', 'rlflx:login', 'vratax:test', 'test']) {
      expect(await answer('SET', key, 'value'), key).toContain('NOPERM');
    }
  });

  it('refuses destructive and administrative commands', async () => {
    for (const command of [['FLUSHALL'], ['CONFIG', 'SET', 'maxmemory', '1'], ['ACL', 'LIST']]) {
      expect(await answer(...command), command.join(' ')).toContain('NOPERM');
    }
  });
});
