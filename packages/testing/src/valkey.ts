// SPDX-License-Identifier: Apache-2.0
// Valkey as compose.yaml runs it: the same image, valkey.conf and ACL as `pnpm dev:setup`, so
// a key without the `vrata:` prefix fails in tests and not in production
// (docs/architecture/data-model.md#valkey-keys).

import { readFile } from 'node:fs/promises';
import { randomToken } from '@vrata/crypto';
import { startContainer, type CommandResult } from './docker.js';
import { infra, secretsFolder } from './files.js';

/** As in compose.yaml and compose.prod.yaml; files.test.ts fails when they differ. */
export const VALKEY_IMAGE = 'valkey/valkey:8-alpine';
const PORT = 6379;

export interface TestValkey {
  readonly url: string;
  readonly user: string;
  /** Generated for this container. */
  readonly password: string;
  /** Runs one command with valkey-cli as the application user. */
  command(...args: readonly string[]): Promise<CommandResult>;
  /** The same without logging in. */
  anonymousCommand(...args: readonly string[]): Promise<CommandResult>;
  stop(): Promise<void>;
}

export async function startValkey(): Promise<TestValkey> {
  const user = 'vrata';
  const password = randomToken();
  const template = await readFile(infra('valkey/users.acl.template'), 'utf8');
  const secrets = await secretsFolder({
    valkey_acl: template.replaceAll('{{password}}', () => password),
  });
  try {
    const container = await startContainer({
      image: VALKEY_IMAGE,
      port: PORT,
      mounts: {
        [secrets.path]: '/run/secrets',
        [infra('valkey/valkey.conf')]: '/usr/local/etc/valkey/valkey.conf',
      },
      command: ['valkey-server', '/usr/local/etc/valkey/valkey.conf'],
      // An unauthenticated PING answers NOAUTH, which still proves the server is up.
      ready: ['sh', '-c', "valkey-cli ping 2>&1 | grep -qE 'PONG|NOAUTH'"],
    });
    return {
      url: `redis://127.0.0.1:${String(container.port)}`,
      user,
      password,
      command: (...args) =>
        container.exec([
          'valkey-cli',
          '-e',
          '--no-auth-warning',
          '--user',
          user,
          '--pass',
          password,
          ...args,
        ]),
      anonymousCommand: (...args) => container.exec(['valkey-cli', '-e', ...args]),
      stop: async () => {
        try {
          await container.stop();
        } finally {
          await secrets.remove();
        }
      },
    };
  } catch (error) {
    await secrets.remove();
    throw error;
  }
}
