// SPDX-License-Identifier: Apache-2.0
// Test helpers: a valid worker configuration with an ephemeral port and a logger that records
// its output. Secrets are obviously fake and generated at runtime (tests rules).

import { Writable } from 'node:stream';
import { loadConfig, workerConfig, type WorkerConfig } from '@vrata/config';
import { createLogger, type Logger } from '@vrata/logger';

const fakeSecret = (label: string) => `fake-${label}-${String(Date.now())}`.padEnd(40, 'x');

const files = new Map<string, string>([
  ['/run/secrets/pg', `${fakeSecret('pg')}\n`],
  ['/run/secrets/valkey', `${fakeSecret('valkey')}\n`],
]);

function readFile(path: string): string {
  const content = files.get(path);
  if (content === undefined) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
  return content;
}

/** A configuration as `loadConfig` builds it, listening on a port chosen by the OS. */
export function testConfig(): WorkerConfig {
  const result = loadConfig(workerConfig, {
    env: {
      VRATA_ENV: 'test',
      LOG_LEVEL: 'debug',
      VRATA_PUBLIC_AUTH_URL: 'https://auth.example.test',
      VRATA_DATABASE_HOST: 'postgres',
      VRATA_DATABASE_NAME: 'vrata',
      VRATA_DATABASE_USER: 'vrata_worker',
      VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/pg',
      VRATA_VALKEY_URL: 'redis://valkey:6379',
      VRATA_VALKEY_USER: 'vrata',
      VRATA_VALKEY_PASSWORD_FILE: '/run/secrets/valkey',
      VRATA_SMTP_HOST: 'mailpit',
      VRATA_SMTP_PORT: '1025',
      VRATA_MAIL_FROM: 'Vrata <no-reply@example.test>',
    },
    readFile,
  });
  if (!result.ok) {
    throw new Error(result.problems.map((problem) => problem.variable).join(', '));
  }
  return { ...result.value, port: 0 };
}

export interface CapturedLogger {
  readonly logger: Logger;
  readonly records: () => Record<string, unknown>[];
}

export function captureLogger(): CapturedLogger {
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
  const logger = createLogger({ service: 'worker', level: 'debug', destination });
  const records = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { logger, records };
}
