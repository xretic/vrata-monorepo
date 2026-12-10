// SPDX-License-Identifier: Apache-2.0
// OpenTelemetry bootstrap. Metrics are always collected and served for a Prometheus pull scrape
// (the service's internal /metrics route); traces and pushed metrics go over OTLP/HTTP only when
// an endpoint is configured. Built from the individual SDK packages instead of
// @opentelemetry/sdk-node, which pulls in gRPC (and protobufjs with an install script), Zipkin
// and log exporters that Vrata does not use. Instrumentations are added explicitly per service,
// never the auto-instrumentation bundle.

import { context, metrics, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { PrometheusExporter, PrometheusSerializer } from '@opentelemetry/exporter-prometheus';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  MeterProvider,
  PeriodicExportingMetricReader,
  type MetricReader,
} from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';

/** Content type of `scrapeMetrics()` output (Prometheus text exposition format 0.0.4). */
export const PROMETHEUS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

export interface TelemetryOptions {
  readonly service: string;
  /** From @vrata/config (`OTEL_EXPORTER_OTLP_ENDPOINT`); telemetry is off when undefined. */
  readonly otlpEndpoint: string | undefined;
  /** Per-export timeout including retries; the exporters' default (10 s) when omitted. */
  readonly exportTimeoutMillis?: number;
}

export interface Telemetry {
  /** True when traces and metrics are also pushed over OTLP (an endpoint is configured). */
  readonly enabled: boolean;
  /**
   * The current metrics in the Prometheus text format (`PROMETHEUS_CONTENT_TYPE`), for the
   * service's internal `/metrics` route only (SEC-NET-02). Rejects after shutdown.
   */
  scrapeMetrics(): Promise<string>;
  /** Flushes and stops exporters; call during graceful shutdown. Safe to call twice. */
  shutdown(): Promise<void>;
}

/** OTLP/HTTP signal URLs for a collector base URL (trailing slashes ignored). */
export function otlpUrls(endpoint: string): { readonly traces: string; readonly metrics: string } {
  const base = endpoint.replace(/\/+$/, '');
  return { traces: `${base}/v1/traces`, metrics: `${base}/v1/metrics` };
}

/**
 * Starts metrics (always) and tracing (with an OTLP endpoint) and registers them globally. The
 * resource carries only `service.name`: no host, process or command-line attributes (no
 * deployment or personal data in telemetry). Span and metric attributes are the
 * instrumentations' job and never carry personal data.
 */
export function startTelemetry(options: TelemetryOptions): Telemetry {
  const resource = resourceFromAttributes({ 'service.name': options.service });
  // Used only as a pull reader: without preventServerStart the exporter opens its own HTTP
  // server on :9464, a listener outside our control (SEC-NET-02). Its request handler is not
  // used either: it writes collection errors into the response body.
  const prometheus = new PrometheusExporter({ preventServerStart: true });
  const serializer = new PrometheusSerializer();
  const readers: MetricReader[] = [prometheus];

  let tracerProvider: TracerProvider | undefined;
  if (options.otlpEndpoint !== undefined) {
    const urls = otlpUrls(options.otlpEndpoint);
    const timeout =
      options.exportTimeoutMillis === undefined
        ? {}
        : { timeoutMillis: options.exportTimeoutMillis };
    readers.push(
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: urls.metrics, ...timeout }),
      }),
    );
    tracerProvider = new TracerProvider({
      resource,
      spanProcessors: [
        new BatchSpanProcessor({
          exporter: new OTLPTraceExporter({ url: urls.traces, ...timeout }),
        }),
      ],
    });
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(tracerProvider);
  }
  const meterProvider = new MeterProvider({ resource, readers });
  metrics.setGlobalMeterProvider(meterProvider);

  let stopped: Promise<void> | undefined;
  return Object.freeze({
    enabled: tracerProvider !== undefined,
    scrapeMetrics: async () => {
      // Partial errors (a throwing observable callback) only drop that instrument's points.
      const { resourceMetrics } = await prometheus.collect();
      return serializer.serialize(resourceMetrics);
    },
    shutdown: () => {
      stopped ??= Promise.allSettled([tracerProvider?.shutdown(), meterProvider.shutdown()]).then(
        () => {
          metrics.disable();
          if (tracerProvider !== undefined) {
            trace.disable();
            context.disable();
          }
        },
      );
      return stopped;
    },
  });
}
