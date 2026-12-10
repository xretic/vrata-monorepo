// SPDX-License-Identifier: Apache-2.0
import { Server } from 'node:net';
import { Writable } from 'node:stream';
import { metrics, trace } from '@opentelemetry/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger, type Logger } from './logger.js';
import { otlpUrls, PROMETHEUS_CONTENT_TYPE, startTelemetry, type Telemetry } from './telemetry.js';
import { activeTraceId } from './trace-id.js';

// A closed port on loopback: exports fail fast and nothing leaves the machine (tests rules:
// no internet access).
const CLOSED_LOOPBACK = 'http://127.0.0.1:9';

function captureLogger(): { readonly logger: Logger; readonly lines: string[] } {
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
  return { logger, lines };
}

const parse = (lines: readonly string[]) =>
  lines.map((line) => JSON.parse(line) as Record<string, unknown>);

let telemetry: Telemetry | undefined;
afterEach(async () => {
  await telemetry?.shutdown();
  telemetry = undefined;
});

describe('startTelemetry', () => {
  const { logger } = captureLogger();

  it('does not trace without an endpoint', async () => {
    telemetry = startTelemetry({ service: 'test-service', otlpEndpoint: undefined, logger });
    expect(telemetry.enabled).toBe(false);
    trace.getTracer('test').startActiveSpan('span', (span) => {
      expect(activeTraceId()).toBeUndefined();
      span.end();
    });
    await telemetry.shutdown();
  });

  it('SEC-NET-02: serves metrics for a pull scrape without an endpoint and opens no port of its own', async () => {
    // The exporter's own HTTP server (default :9464) must never listen. It is unref'd, so
    // process.getActiveResourcesInfo() would not show it; watch every listen() call, until
    // after the first scrape in case a future version starts it later.
    const listen = vi.spyOn(Server.prototype, 'listen');
    let scraped: string;
    let listenCalls: number;
    try {
      telemetry = startTelemetry({ service: 'test-service', otlpEndpoint: undefined, logger });
      metrics.getMeter('test').createCounter('vrata_test_events').add(2, { outcome: 'ok' });
      scraped = await telemetry.scrapeMetrics();
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      listenCalls = listen.mock.calls.length;
      listen.mockRestore();
    }

    expect(listenCalls).toBe(0);
    expect(PROMETHEUS_CONTENT_TYPE).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(scraped).toContain('# TYPE vrata_test_events_total counter');
    expect(scraped).toMatch(/^vrata_test_events_total\{[^}]*outcome="ok"[^}]*\} 2$/m);
    expect(scraped).toMatch(/^target_info\{service_name="test-service"\} 1$/m);
  });

  it('logs collection errors by name only and still serves the other metrics', async () => {
    const captured = captureLogger();
    const sentinel = `callback-detail-${String(Date.now())}`;
    telemetry = startTelemetry({
      service: 'test-service',
      otlpEndpoint: undefined,
      logger: captured.logger,
    });
    const meter = metrics.getMeter('test');
    meter.createCounter('vrata_test_healthy').add(1);
    meter.createObservableGauge('vrata_test_broken').addCallback(() => {
      throw new TypeError(sentinel);
    });

    expect(await telemetry.scrapeMetrics()).toMatch(/^vrata_test_healthy_total\{[^}]*\} 1$/m);
    expect(parse(captured.lines)).toEqual([
      expect.objectContaining({
        level: 'warn',
        msg: 'metrics collection had errors',
        error_count: 1,
        error_names: ['TypeError'],
      }),
    ]);
    expect(captured.lines.join('\n')).not.toContain(sentinel);
  });

  it('concurrent scrapes share one collection; a later scrape collects again', async () => {
    telemetry = startTelemetry({ service: 'test-service', otlpEndpoint: undefined, logger });
    let observed = 0;
    metrics
      .getMeter('test')
      .createObservableGauge('vrata_test_observed')
      .addCallback((result) => {
        observed += 1;
        result.observe(observed);
      });

    const [first, second] = await Promise.all([
      telemetry.scrapeMetrics(),
      telemetry.scrapeMetrics(),
    ]);
    expect(observed).toBe(1);
    expect(second).toBe(first);

    await telemetry.scrapeMetrics();
    expect(observed).toBe(2);
  });

  it('refuses a second start while one runs, and the running one keeps its registration', async () => {
    telemetry = startTelemetry({ service: 'first-service', otlpEndpoint: undefined, logger });

    expect(() =>
      startTelemetry({ service: 'second-service', otlpEndpoint: CLOSED_LOOPBACK, logger }),
    ).toThrow('OpenTelemetry is already registered');

    metrics.getMeter('test').createCounter('vrata_test_after_refusal').add(1);
    expect(await telemetry.scrapeMetrics()).toMatch(/^vrata_test_after_refusal_total\{/m);
  });

  it('refuses to scrape after shutdown; a new start registers its own provider', async () => {
    telemetry = startTelemetry({ service: 'test-service', otlpEndpoint: undefined, logger });
    await telemetry.shutdown();
    await expect(telemetry.scrapeMetrics()).rejects.toThrow();

    telemetry = startTelemetry({ service: 'second-service', otlpEndpoint: undefined, logger });
    metrics.getMeter('test').createCounter('vrata_test_restarted').add(1);
    expect(await telemetry.scrapeMetrics()).toContain('vrata_test_restarted_total');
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
    const captured = captureLogger();
    telemetry = startTelemetry({
      service: 'test-service',
      otlpEndpoint: CLOSED_LOOPBACK,
      exportTimeoutMillis: 1000,
      logger: captured.logger,
    });
    expect(telemetry.enabled).toBe(true);

    let traceId: string | undefined;
    trace.getTracer('test').startActiveSpan('request', (span) => {
      traceId = activeTraceId();
      captured.logger.info('inside span');
      span.end();
    });
    captured.logger.info('outside span');

    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    const [inside, outside] = parse(captured.lines);
    expect(inside?.['trace_id']).toBe(traceId);
    expect(outside?.['trace_id']).toBeUndefined();

    // The pull reader works next to the OTLP push reader.
    metrics.getMeter('test').createCounter('vrata_test_pushed').add(1);
    expect(await telemetry.scrapeMetrics()).toMatch(/^vrata_test_pushed_total\{[^}]*\} 1$/m);

    await telemetry.shutdown();
    await telemetry.shutdown(); // idempotent
    // Shutdown unregistered everything, so tracing is off again.
    trace.getTracer('test').startActiveSpan('after', (span) => {
      expect(activeTraceId()).toBeUndefined();
      span.end();
    });
  }, 30_000);
});
