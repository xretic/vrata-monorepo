// SPDX-License-Identifier: Apache-2.0
// OpenTelemetry bootstrap. Metrics are always collected and served for a Prometheus pull scrape
// (the service's internal /metrics route); traces and pushed metrics go over OTLP/HTTP only when
// an endpoint is configured. Built from the individual SDK packages instead of
// @opentelemetry/sdk-node, which pulls in gRPC (and protobufjs with an install script), Zipkin
// and log exporters that Vrata does not use. Instrumentations are added explicitly per service,
// never the auto-instrumentation bundle.

import { context, metrics, trace, type ContextManager } from '@opentelemetry/api';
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
import type { Logger } from './logger.js';

/** Content type of `scrapeMetrics()` output (Prometheus text exposition format 0.0.4). */
export const PROMETHEUS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

export interface TelemetryOptions {
  readonly service: string;
  /**
   * From @vrata/config (`OTEL_EXPORTER_OTLP_ENDPOINT`). When undefined nothing is traced or
   * pushed; metrics are still collected for `scrapeMetrics()`.
   */
  readonly otlpEndpoint: string | undefined;
  /** Receives problems that would otherwise only reach OpenTelemetry's silent `diag`. */
  readonly logger: Logger;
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
  let base = endpoint;
  while (base.endsWith('/')) base = base.slice(0, -1);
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

  let tracing:
    { readonly provider: TracerProvider; readonly contextManager: ContextManager } | undefined;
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
    tracing = {
      provider: new TracerProvider({
        resource,
        spanProcessors: [
          new BatchSpanProcessor({
            exporter: new OTLPTraceExporter({ url: urls.traces, ...timeout }),
          }),
        ],
      }),
      contextManager: new AsyncLocalStorageContextManager(),
    };
  }
  const meterProvider = new MeterProvider({ resource, readers });
  const stopProviders = () =>
    Promise.allSettled([tracing?.provider.shutdown(), meterProvider.shutdown()]);

  // The API refuses a second registration with only a `diag` message, which nobody sees: the
  // new providers would then record nothing, and this instance's shutdown would unregister the
  // running instance's globals. Fail loudly instead, and unregister only what this call set.
  const globals: GlobalRegistration[] = [
    {
      set: () => metrics.setGlobalMeterProvider(meterProvider),
      unset: () => {
        metrics.disable();
      },
    },
  ];
  if (tracing !== undefined) {
    const { provider, contextManager } = tracing;
    globals.push(
      {
        set: () => context.setGlobalContextManager(contextManager.enable()),
        // Also disables the context manager.
        unset: () => {
          context.disable();
        },
      },
      {
        set: () => trace.setGlobalTracerProvider(provider),
        unset: () => {
          trace.disable();
        },
      },
    );
  }
  const registered: GlobalRegistration[] = [];
  const unregisterAll = () => {
    for (const global of registered) global.unset();
  };
  for (const global of globals) {
    if (!global.set()) {
      unregisterAll();
      tracing?.contextManager.disable();
      void stopProviders();
      throw new Error('OpenTelemetry is already registered: shut down the running telemetry first');
    }
    registered.push(global);
  }

  const scrape = async (): Promise<string> => {
    const { resourceMetrics, errors } = await prometheus.collect();
    // A throwing observable callback only drops its own points. Names only: an error message
    // is free text and may quote data (the exporter's own handler would print it).
    if (errors.length > 0) {
      options.logger.warn(
        { error_count: errors.length, error_names: errors.map(errorName) },
        'metrics collection had errors',
      );
    }
    return serializer.serialize(resourceMetrics);
  };

  let scraping: Promise<string> | undefined;
  let stopped: Promise<void> | undefined;
  return Object.freeze({
    enabled: tracing !== undefined,
    // Concurrent scrapes share one collection (like /readyz), so a peer sending many requests
    // cannot multiply the work of observable callbacks.
    scrapeMetrics: () => {
      scraping ??= scrape().finally(() => {
        scraping = undefined;
      });
      return scraping;
    },
    shutdown: () => {
      stopped ??= stopProviders().then(unregisterAll);
      return stopped;
    },
  });
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** A global OpenTelemetry API this call registers, and how to undo it. */
interface GlobalRegistration {
  /** False when the API refused because another instance holds it. */
  readonly set: () => boolean;
  readonly unset: () => void;
}
