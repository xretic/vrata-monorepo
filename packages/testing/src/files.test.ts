// SPDX-License-Identifier: Apache-2.0
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { infra, secretsFolder } from './files.js';
import { POSTGRES_AUTH, POSTGRES_IMAGE } from './postgres.js';
import { VALKEY_IMAGE } from './valkey.js';

it('finds the infra files the containers mount', () => {
  for (const file of [
    'postgres/init/10-roles.sh',
    'valkey/valkey.conf',
    'valkey/users.acl.template',
  ]) {
    expect(existsSync(infra(file)), file).toBe(true);
  }
});

it('SEC-DATA-02: tests run the images and authentication that compose runs', async () => {
  for (const file of ['compose.yaml', 'compose.prod.yaml']) {
    const compose = await readFile(infra(`../${file}`), 'utf8');
    // Renovate may append a digest to the tag.
    const images = [...compose.matchAll(/^ {4}image: ((?:postgres|valkey)[^@\s]*)/gm)].map(
      ([, image]) => image,
    );
    expect(images, file).toEqual([POSTGRES_IMAGE, VALKEY_IMAGE]);
    expect(compose, file).toMatch(new RegExp(`POSTGRES_INITDB_ARGS: '[^']*${POSTGRES_AUTH}`));
    // Would replace SCRAM for every host but loopback.
    expect(compose, file).not.toContain('POSTGRES_HOST_AUTH_METHOD');
  }
});

it('writes secrets to a new folder and removes it without a trace', async () => {
  const folder = await secretsFolder({ name: 'generated' });
  expect(await readFile(path.join(folder.path, 'name'), 'utf8')).toBe('generated');
  await folder.remove();
  expect(existsSync(path.dirname(folder.path))).toBe(false);
});
