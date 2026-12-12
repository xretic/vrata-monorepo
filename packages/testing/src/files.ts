// SPDX-License-Identifier: Apache-2.0
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** A file or folder under infra/, so tests run with the configuration the stack uses. */
export function infra(relative: string): string {
  // src/ and dist/ are both three levels below the repository root.
  return fileURLToPath(new URL(`../../../infra/${relative}`, import.meta.url));
}

export interface SecretsFolder {
  readonly path: string;
  remove(): Promise<void>;
}

/**
 * Writes files for a read-only mount at /run/secrets. The folder and files are readable by any
 * UID, because the container's service user has another one; their parent folder is private to
 * the current user. Only for values generated for one run.
 */
export async function secretsFolder(
  files: Readonly<Record<string, string>>,
): Promise<SecretsFolder> {
  const parent = await mkdtemp(path.join(tmpdir(), 'vrata-test-'));
  const remove = () => rm(parent, { recursive: true, force: true });
  try {
    const folder = path.join(parent, 'secrets');
    await mkdir(folder);
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(folder, name);
      await writeFile(file, content);
      // Not left to the umask.
      await chmod(file, 0o644);
    }
    await chmod(folder, 0o755);
    return { path: folder, remove };
  } catch (error) {
    await remove();
    throw error;
  }
}
