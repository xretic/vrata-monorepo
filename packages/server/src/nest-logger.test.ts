// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { createLogger } from '@vrata/logger';
import { describe, expect, it } from 'vitest';
import { NestPinoLogger } from './nest-logger.js';

function capture(): {
  readonly nest: NestPinoLogger;
  readonly lines: () => Record<string, unknown>[];
} {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString('utf8'));
      callback();
    },
  });
  const logger = createLogger({ service: 'nest-test', level: 'trace', destination });
  return {
    nest: new NestPinoLogger(logger),
    lines: () =>
      chunks
        .join('')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe('NestPinoLogger', () => {
  it('maps every Nest level to a JSON line with the Nest context', () => {
    const { nest, lines } = capture();
    nest.log('routes mapped', 'RoutesResolver');
    nest.warn('deprecated', 'Core');
    nest.debug('detail');
    nest.verbose('more detail');
    nest.fatal('dead');
    nest.error('failed', 'Error: x\n    at y', 'ExceptionHandler');
    expect(lines().map((line) => line['level'])).toEqual([
      'debug',
      'warn',
      'debug',
      'trace',
      'fatal',
      'error',
    ]);
    expect(lines()[0]).toMatchObject({ msg: 'routes mapped', nest_context: 'RoutesResolver' });
    expect(lines()[5]).toMatchObject({ msg: 'failed', nest_context: 'ExceptionHandler' });
    expect(lines()[5]?.['stack']).toContain('at y');
  });

  it('SEC-DATA-03: redacts credentials in Nest messages and stacks', () => {
    const { nest, lines } = capture();
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'c2lnbmF0dXJl'].join('.');
    nest.error(new Error(`token ${jwt}`), `Error\n    at Bearer ${jwt}`);
    expect(JSON.stringify(lines())).not.toContain(jwt);
  });

  it('describes non-string messages without dumping them', () => {
    const { nest, lines } = capture();
    nest.warn({ secret: 'x' });
    expect(lines()[0]).toMatchObject({ msg: 'nest log' });
  });
});
