// SPDX-License-Identifier: Apache-2.0
import { Server } from 'node:net';
import { Writable } from 'node:stream';
import { metrics, trace } from '@opentelemetry/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from './logger.js';
import { otlpUrls, PROMETHEUS_CONTENT_TYPE, startTelemetry, type Telemetry } from './telemetry.js';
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
  it('traces nothing and pushes nothing without an endpoint', async () => {
    telemetry = startTelemetry({ service: 'test-service', otlpEndpoint: undefined });
    expect(telemetry.enabled).toBe(false);
    trace.getTracer('test').startActiveSpan('span', (span) => {
      expect(activeTraceId()).toBeUndefined();
      span.end();
    });
    await telemetry.shutdown();
  });

  it('SEC-NET-02: serves metrics for a pull scrape without an endpoint and opens no port of its own', async () => {
    // The exporter's own HTTP server (default :9464) must never listen. It is unref'd, so
    // process.getActiveResourcesInfo() would not show it; watch every listen() call instead.
    const listen = vi.spyOn(Server.prototype, 'listen');
    telemetry = startTelemetry({ service: 'test-service', otlpEndpoint: undefined });
    const listenCalls = listen.mock.calls.length;
    listen.mockRestore();
    expect(listenCalls).toBe(0);

    metrics.getMeter('test').createCounter('vrata_test_events').add(2, { outcome: 'ok' });
    const scraped = await telemetry.scrapeMetrics();

    expect(PROMETHEUS_CONTENT_TYPE).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(scraped).toContain('# TYPE vrata_test_events_total counter');
    expect(scraped).toMatch(/^vrata_test_events_total\{[^}]*outcome="ok"[^}]*\} 2$/m);
    expect(scraped).toMatch(/^target_info\{service_name="test-service"\} 1$/m);
  });

  it('refuses to scrape after shutdown; a new start registers its own provider', async () => {
    telemetry = startTelemetry({ service: 'test-service', otlpEndpoint: undefined });
    await telemetry.shutdown();
    await expect(telemetry.scrapeMetrics()).rejects.toThrow();

    telemetry = startTelemetry({ service: 'second-service', otlpEndpoint: undefined });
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

    // The pull reader works next to the OTLP push reader.
    metrics.getMeter('test').createCounter('vrata_test_pushed').add(1);
    expect(await telemetry.scrapeMetrics()).toMatch(/^vrata_test_pushed_total\{[^}]*\} 1$/m);

    await telemetry.shutdown();
    await telemetry.shutdown(); // idempotent
  }, 30_000);
});
