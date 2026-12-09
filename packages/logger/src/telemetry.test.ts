// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import { trace } from '@opentelemetry/api';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from './logger.js';
import { otlpUrls, startTelemetry, type Telemetry } from './telemetry.js';
import { activeTraceId } from './trace-id.js';

// A closed port on loopback: exports fail fast and nothing leaves the machine (tests rules:
// no internet access).
const CLOSED_LOOPBACK = 'http://127.0.0.1:9';

let telemetry: Telemetry | undefined;
afterEach(async () => {
  await telemetry?.shutdown();
  telemetry = undefined;
});

describe('startTelemetry', () => {
  it('is disabled and starts nothing without an endpoint', async () => {
    telemetry = startTelemetry({ service: 'test-service', otlpEndpoint: undefined });
    expect(telemetry.enabled).toBe(false);
    trace.getTracer('test').startActiveSpan('span', (span) => {
      expect(activeTraceId()).toBeUndefined();
      span.end();
    });
    await telemetry.shutdown();
  });

  it('builds OTLP/HTTP signal URLs and ignores trailing slashes', () => {
    expect(otlpUrls('http://lgtm:4318/')).toEqual({
      traces: 'http://lgtm:4318/v1/traces',
      metrics: 'http://lgtm:4318/v1/metrics',
    });
    expect(otlpUrls('https://otel.corp.internal/otlp//').traces).toBe(
      'https://otel.corp.internal/otlp/v1/traces',
    );
  });

  it('with an endpoint, adds the active trace ID to log lines and shuts down cleanly', async () => {
    telemetry = startTelemetry({
      service: 'test-service',
      otlpEndpoint: CLOSED_LOOPBACK,
      exportTimeoutMillis: 1000,
    });
    expect(telemetry.enabled).toBe(true);

    const lines: string[] = [];
    const logger = createLogger({
      service: 'test-service',
      level: 'info',
      destination: new Writable({
        write(chunk: Buffer, _encoding, callback) {
          lines.push(chunk.toString('utf8'));
          callback();
        },
      }),
    });

    let traceId: string | undefined;
    trace.getTracer('test').startActiveSpan('request', (span) => {
      traceId = activeTraceId();
      logger.info('inside span');
      span.end();
    });
    logger.info('outside span');

    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    const [inside, outside] = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(inside?.['trace_id']).toBe(traceId);
    expect(outside?.['trace_id']).toBeUndefined();

    await telemetry.shutdown();
    await telemetry.shutdown(); // idempotent
  }, 30_000);
});
