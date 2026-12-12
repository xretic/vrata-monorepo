// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { dockerAvailable, startContainer } from './docker.js';
import { infra } from './files.js';
import { VALKEY_IMAGE } from './valkey.js';

const leftovers = (marker: string) =>
  spawnSync('docker', ['ps', '--all', '--quiet', '--filter=label=org.vrata.test=1', '--no-trunc'], {
    encoding: 'utf8',
  })
    .stdout.split('\n')
    .filter((id) => id !== '')
    .filter((id) =>
      spawnSync('docker', ['inspect', '--format={{json .Config}}', id], {
        encoding: 'utf8',
      }).stdout.includes(marker),
    );

describe.skipIf(!dockerAvailable())('startContainer', () => {
  const base = { image: VALKEY_IMAGE, port: 6379, mounts: {}, ready: ['true'] };

  it('reports the log of a container that exits during start, and removes it', async () => {
    const command = ['sh', '-c', 'echo broken-init-script; exit 3'];
    const start = startContainer({ ...base, command, ready: ['false'] });
    await expect(start).rejects.toThrow(/did not become ready:[^]*broken-init-script/);
    expect(leftovers('broken-init-script')).toEqual([]);
  });

  it('removes a container that was created but could not start', async () => {
    // Docker creates the container, then refuses to start it: nothing may be mounted on /proc.
    const impossible = {
      ...base,
      mounts: { [infra('valkey')]: '/proc' },
      env: { MARKER: 'never-started' },
    };
    await expect(startContainer(impossible)).rejects.toThrow(/docker run .* failed/);
    expect(leftovers('never-started')).toEqual([]);
  });
});
