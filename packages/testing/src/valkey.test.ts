// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dockerAvailable } from './docker.js';
import { infra } from './files.js';
import { startValkey, type TestValkey } from './valkey.js';

describe.skipIf(!dockerAvailable())('startValkey', () => {
  let valkey: TestValkey | undefined;
  beforeAll(async () => {
    valkey = await startValkey();
  });
  afterAll(() => valkey?.stop());

  const started = () => {
    if (valkey === undefined) throw new Error('Valkey did not start');
    return valkey;
  };
  const text = ({ stdout, stderr }: { stdout: string; stderr: string }) =>
    `${stdout}${stderr}`.trim();
  const answer = async (...args: string[]) => text(await started().command(...args));

  it('SEC-DATA-02: refuses clients that do not log in', async () => {
    for (const command of [['GET', 'vrata:test'], ['SET', 'vrata:test', 'value'], ['INFO']]) {
      const refused = text(await started().anonymousCommand(...command));
      expect(refused, command.join(' ')).toContain('NOAUTH');
    }
  });

  it('accepts keys under vrata: and refuses every other key', async () => {
    expect(await answer('SET', 'vrata:test', 'value')).toBe('OK');
    expect(await answer('GET', 'vrata:test')).toBe('value');
    for (const key of ['bull:queue', 'rlflx:login', 'vratax:test', 'test']) {
      expect(await answer('SET', key, 'value'), key).toContain('NOPERM');
    }
  });

  it('refuses destructive and administrative commands', async () => {
    const commands = [
      'FLUSHALL',
      'FLUSHDB',
      'DEBUG JMAP',
      'SHUTDOWN NOSAVE',
      'CONFIG SET maxmemory 1',
      'CONFIG REWRITE',
      'ACL LIST',
      'MODULE LIST',
      'SAVE',
      'BGSAVE',
      'BGREWRITEAOF',
      'REPLICAOF NO ONE',
      'SLAVEOF NO ONE',
      'MONITOR',
      'FAILOVER',
      'KEYS *',
    ];
    for (const command of commands) {
      // The server turns DEBUG and MODULE off itself, before it looks at the ACL.
      expect(await answer(...command.split(' ')), command).toMatch(/NOPERM|command not allowed/);
    }
    // Every denied command of the template is in the list above.
    const template = await readFile(infra('valkey/users.acl.template'), 'utf8');
    const denied = [...template.matchAll(/ -([a-z|]+)/g)].map(([, name = '']) => name);
    expect(denied).toHaveLength(commands.length);
  });
});
