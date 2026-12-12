// SPDX-License-Identifier: Apache-2.0
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { infra, secretsFolder } from './files.js';

it('finds the infra files the containers mount', () => {
  for (const file of [
    'postgres/init/10-roles.sh',
    'valkey/valkey.conf',
    'valkey/users.acl.template',
  ]) {
    expect(existsSync(infra(file)), file).toBe(true);
  }
});

it('writes secrets to a new folder and removes it without a trace', async () => {
  const folder = await secretsFolder({ name: 'generated' });
  expect(await readFile(path.join(folder.path, 'name'), 'utf8')).toBe('generated');
  await folder.remove();
  expect(existsSync(path.dirname(folder.path))).toBe(false);
});
