// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { captureLogger } from '../test-support/fixtures.js';
import { NestLogger } from './nest-logger.js';

describe('NestLogger', () => {
  it('maps every Nest level to a JSON log line with the Nest context', () => {
    const captured = captureLogger('trace');
    const nest = new NestLogger(captured.logger);

    nest.log('started', 'NestFactory');
    nest.warn('slow', 'RoutesResolver');
    nest.debug('detail', 'InstanceLoader');
    nest.verbose('trace detail', 'InstanceLoader');
    nest.fatal('fatal', 'NestApplication');
    nest.log({ not: 'a string' });

    expect(
      captured.records().map(({ level, msg, nest_context }) => [level, msg, nest_context]),
    ).toEqual([
      ['info', 'started', 'NestFactory'],
      ['warn', 'slow', 'RoutesResolver'],
      ['debug', 'detail', 'InstanceLoader'],
      ['trace', 'trace detail', 'InstanceLoader'],
      ['fatal', 'fatal', 'NestApplication'],
      ['info', '[object Object]', undefined],
    ]);
  });

  it('SEC-DATA-03: errors and extra parameters go through redaction', () => {
    const captured = captureLogger();
    const nest = new NestLogger(captured.logger);
    const bearer = `Bearer secret-${String(Date.now())}`;

    nest.error(new Error(`failed with ${bearer}`), { authorization: bearer }, 'ExceptionHandler');

    const [record] = captured.records();
    expect(record).toMatchObject({ level: 'error', nest_context: 'ExceptionHandler' });
    expect(captured.lines.join('\n')).not.toContain(bearer);
  });
});
