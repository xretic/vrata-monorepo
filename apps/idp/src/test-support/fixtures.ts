// SPDX-License-Identifier: Apache-2.0
// Test helpers: a valid idp configuration with ephemeral ports and a logger that records its
// output. Secrets are obviously fake and generated at runtime (tests rules).

import { Writable } from 'node:stream';
import { idpConfig, loadConfig, type IdpConfig } from '@vrata/config';
import { createLogger, type Logger, type LogLevel } from '@vrata/logger';

const fakeSecret = (label: string) => `fake-${label}-${String(Date.now())}`.padEnd(40, 'x');

const files = new Map<string, string>([
  ['/run/secrets/pg', `${fakeSecret('pg')}\n`],
  ['/run/secrets/valkey', `${fakeSecret('valkey')}\n`],
  ['/run/secrets/cookie_keys', `${fakeSecret('cookie')}\n`],
]);

function readFile(path: string): string {
  const content = files.get(path);
  if (content === undefined) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
  return content;
}

/** A configuration as `loadConfig` builds it, listening on ports chosen by the OS. */
export function testConfig(overrides: Readonly<Record<string, string>> = {}): IdpConfig {
  const result = loadConfig(idpConfig, {
    env: {
      VRATA_ENV: 'test',
      LOG_LEVEL: 'debug',
      VRATA_PUBLIC_AUTH_URL: 'https://auth.example.test',
      VRATA_DATABASE_HOST: 'postgres',
      VRATA_DATABASE_NAME: 'vrata',
      VRATA_DATABASE_USER: 'vrata_idp',
      VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/pg',
      VRATA_VALKEY_URL: 'redis://valkey:6379',
      VRATA_VALKEY_USER: 'vrata',
      VRATA_VALKEY_PASSWORD_FILE: '/run/secrets/valkey',
      VRATA_KEK_FILE: '/run/secrets/kek',
      VRATA_COOKIE_KEYS_FILE: '/run/secrets/cookie_keys',
      ...overrides,
    },
    readFile,
  });
  if (!result.ok) {
    throw new Error(result.problems.map((problem) => problem.variable).join(', '));
  }
  return { ...result.value, listeners: { public: 0, internal: 0 } };
}

export interface CapturedLogger {
  readonly logger: Logger;
  /** Raw output lines, to prove a value never appears anywhere. */
  readonly lines: string[];
  readonly records: () => Record<string, unknown>[];
}

export function captureLogger(level: LogLevel = 'debug'): CapturedLogger {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(
        ...chunk
          .toString('utf8')
          .split('\n')
          .filter((line) => line !== ''),
      );
      callback();
    },
  });
  const logger = createLogger({ service: 'idp', level, destination });
  const records = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { logger, lines, records };
}
