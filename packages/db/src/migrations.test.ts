// SPDX-License-Identifier: Apache-2.0
// Checks of the migration files that need no database.
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { readMigrations } from './migrator.js';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));

describe('migration files', () => {
  const folders: string[] = [];
  const temporary = async () => {
    // Inside the package: drizzle-kit takes paths relative to it.
    await mkdir(path.join(PACKAGE, 'node_modules', '.tmp'), { recursive: true });
    const folder = await mkdtemp(path.join(PACKAGE, 'node_modules', '.tmp', 'migrations-'));
    folders.push(folder);
    return folder;
  };
  afterEach(async () => {
    await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
  });

  it('cover the whole Drizzle schema: `pnpm db:generate` has nothing to add', async () => {
    const copy = await temporary();
    await cp(path.join(PACKAGE, 'migrations'), copy, { recursive: true });
    const before = await readdir(copy);
    const kit = path.join(PACKAGE, 'node_modules', 'drizzle-kit', 'bin.cjs');
    const out = path.relative(PACKAGE, copy).split(path.sep).join('/');
    execFileSync(
      process.execPath,
      [kit, 'generate', '--dialect=postgresql', '--schema=./src/schema', `--out=./${out}`],
      { cwd: PACKAGE, stdio: 'pipe' },
    );
    expect(await readdir(copy)).toEqual(before);
  }, 60_000);

  it('are read in order, and a gap or a stray file is an error', async () => {
    const folder = await temporary();
    await writeFile(path.join(folder, '0001_second.sql'), 'SELECT 2');
    await expect(readMigrations(folder)).rejects.toThrow(/expected 0000_<name>\.sql/);

    await writeFile(path.join(folder, '0000_first.sql'), 'SELECT 1');
    const migrations = await readMigrations(folder);
    expect(migrations.map(({ tag }) => tag)).toEqual(['0000_first', '0001_second']);
    expect(migrations[0]?.hash).toMatch(/^[0-9a-f]{64}$/);

    await writeFile(path.join(folder, 'notes.sql'), '');
    await expect(readMigrations(folder)).rejects.toThrow(/found notes\.sql/);
  });
});
