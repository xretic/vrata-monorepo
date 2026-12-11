// SPDX-License-Identifier: Apache-2.0
// Test helper: a logger that records its output, to prove what was and was not logged.

import { Writable } from 'node:stream';
import { createLogger, type Logger, type LogLevel } from '@vrata/logger';

export interface CapturedLogger {
  readonly logger: Logger;
  /** Raw output lines, to prove a value never appears anywhere. */
  readonly lines: string[];
  readonly records: () => Record<string, unknown>[];
}

export function captureLogger(level: LogLevel = 'debug', service = 'test'): CapturedLogger {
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
  const logger = createLogger({ service, level, destination });
  const records = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { logger, lines, records };
}
