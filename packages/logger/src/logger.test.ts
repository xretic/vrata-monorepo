// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { runWithLogContext } from './context.js';
import { createLogger } from './logger.js';
import { REDACTED_KEYS } from './redact.js';

const SENTINEL = `sentinel-${String(Date.now())}`;

function capture() {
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
  const logger = createLogger({ service: 'test-service', level: 'debug', destination });
  const records = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { logger, lines, records };
}

describe('createLogger', () => {
  it('writes JSON with service, level, time and message', () => {
    const { logger, records } = capture();
    logger.info('started');
    const [record] = records();
    expect(record?.['service']).toBe('test-service');
    expect(record?.['level']).toBe('info');
    expect(record?.['msg']).toBe('started');
    expect(typeof record?.['time']).toBe('string');
  });

  it.each(REDACTED_KEYS.map((key) => [key]))('SEC-DATA-03: %s never appears in output', (key) => {
    const { logger, lines } = capture();
    logger.info({ [key]: SENTINEL, nested: { deeper: { [key]: SENTINEL } } }, 'event');
    logger.child({ [key]: SENTINEL }).warn('child event');
    logger.error({ err: Object.assign(new Error('failed'), { [key]: SENTINEL }) }, 'error event');
    // pino does not run formatters.bindings for children; createLogger guards them itself.
    logger
      .child({ scope: 'a' })
      .child({ [key]: SENTINEL })
      .info('grandchild event');
    const rebound = logger.child({ scope: 'b' });
    rebound.setBindings({ [key]: SENTINEL });
    rebound.info('rebound event');
    expect(lines.length).toBe(5);
    expect(lines.some((line) => line.includes(SENTINEL))).toBe(false);
  });

  it('adds the request context to every line', () => {
    const { logger, records } = capture();
    runWithLogContext({ request_id: 'r-1', realm: 'default', client_id: 'demo-rp' }, () => {
      logger.info('inside');
    });
    logger.info('outside');
    const [inside, outside] = records();
    expect(inside?.['request_id']).toBe('r-1');
    expect(inside?.['realm']).toBe('default');
    expect(inside?.['client_id']).toBe('demo-rp');
    expect(outside?.['request_id']).toBeUndefined();
  });

  it('respects the level', () => {
    const { lines } = capture();
    const quiet = createLogger({
      service: 'x',
      level: 'warn',
      destination: new Writable({
        write(chunk: Buffer, _encoding, callback) {
          lines.push(chunk.toString('utf8'));
          callback();
        },
      }),
    });
    quiet.info('hidden');
    quiet.warn('shown');
    expect(lines.length).toBe(1);
  });
});
