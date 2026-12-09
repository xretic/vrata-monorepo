// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { runWithLogContext } from './context.js';
import { createLogger, type Logger } from './logger.js';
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

  describe('SEC-DATA-03: credentials in the message never appear in output', () => {
    // Built at runtime, never a real token (tests rules).
    const jwt = [
      Buffer.from('{"alg":"ES256"}').toString('base64url'),
      Buffer.from(`{"sub":"${SENTINEL}"}`).toString('base64url'),
      Buffer.from(SENTINEL).toString('base64url'),
    ].join('.');

    it.each([
      [
        'a bearer credential as the message',
        (l: Logger) => {
          l.info(`Bearer ${SENTINEL}`);
        },
      ],
      [
        'a JWT inside a sentence',
        (l: Logger) => {
          l.warn(`refresh failed for token ${jwt}`);
        },
      ],
      [
        'a JWT as a printf argument',
        (l: Logger) => {
          l.info('issued %s', jwt);
        },
      ],
      [
        'a bearer credential as a printf argument',
        (l: Logger) => {
          l.info({ user: 'u1' }, 'header %s', `Bearer ${SENTINEL}`);
        },
      ],
      [
        'a JSON printf argument',
        (l: Logger) => {
          l.info('payload %j', { token: SENTINEL });
        },
      ],
      [
        'an error message (logger.error(err))',
        (l: Logger) => {
          l.error(new Error(`bad token ${jwt}`));
        },
      ],
      [
        'an error message and stack under err',
        (l: Logger) => {
          l.error({ err: new Error(`Bearer ${SENTINEL} rejected`) }, 'failed');
        },
      ],
      [
        'a child logger message',
        (l: Logger) => {
          l.child({ scope: 'a' }).info('issued %s', jwt);
        },
      ],
    ])('%s', (_name, write) => {
      const { logger, lines } = capture();
      write(logger);
      expect(lines.length).toBe(1);
      expect(lines[0]?.includes(SENTINEL)).toBe(false);
      expect(lines[0]?.includes(jwt)).toBe(false);
      expect(lines[0]?.includes('[REDACTED]')).toBe(true);
    });

    it('keeps ordinary messages and the error message text around the credential', () => {
      const { logger, records } = capture();
      logger.info('user %s signed in', 'u1');
      logger.error(new Error(`bad token ${jwt}`));
      const [plain, failed] = records();
      expect(plain?.['msg']).toBe('user u1 signed in');
      expect(failed?.['msg']).toBe('bad token [REDACTED]');
      expect((failed?.['err'] as Record<string, unknown> | undefined)?.['type']).toBe('Error');
    });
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
