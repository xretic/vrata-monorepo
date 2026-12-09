// SPDX-License-Identifier: Apache-2.0
// OpenTelemetry bootstrap: traces and metrics over OTLP/HTTP when an endpoint is configured,
// nothing at all otherwise. Built from the individual SDK packages instead of
// @opentelemetry/sdk-node, which pulls in gRPC (and protobufjs with an install script), Zipkin,
// Prometheus and log exporters that Vrata does not use. Instrumentations are added explicitly
// per service in B0.4 (http/fastify, pg), never the auto-instrumentation bundle.

import { context, metrics, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';

export interface TelemetryOptions {
  readonly service: string;
  /** From @vrata/config (`OTEL_EXPORTER_OTLP_ENDPOINT`); telemetry is off when undefined. */
  readonly otlpEndpoint: string | undefined;
  /** Per-export timeout including retries; the exporters' default (10 s) when omitted. */
  readonly exportTimeoutMillis?: number;
}

export interface Telemetry {
  readonly enabled: boolean;
  /** Flushes and stops exporters; call during graceful shutdown. Safe to call twice. */
  shutdown(): Promise<void>;
}

const DISABLED: Telemetry = Object.freeze({ enabled: false, shutdown: () => Promise.resolve() });

/** OTLP/HTTP signal URLs for a collector base URL (trailing slashes ignored). */
export function otlpUrls(endpoint: string): { readonly traces: string; readonly metrics: string } {
  const base = endpoint.replace(/\/+$/, '');
  return { traces: `${base}/v1/traces`, metrics: `${base}/v1/metrics` };
}

/**
 * Starts tracing and metrics and registers them globally. The resource carries only
 * `service.name`: no host, process or command-line attributes (no deployment or personal data in
 * telemetry). Span attributes are the instrumentations' job and are reviewed in B0.4.
 */
export function startTelemetry(options: TelemetryOptions): Telemetry {
  if (options.otlpEndpoint === undefined) return DISABLED;

  const urls = otlpUrls(options.otlpEndpoint);
  const timeout =
    options.exportTimeoutMillis === undefined ? {} : { timeoutMillis: options.exportTimeoutMillis };
  const resource = resourceFromAttributes({ 'service.name': options.service });
  const tracerProvider = new TracerProvider({
    resource,
    spanProcessors: [
      new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: urls.traces, ...timeout }) }),
    ],
  });
  const meterProvider = new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: urls.metrics, ...timeout }),
      }),
    ],
  });
  const contextManager = new AsyncLocalStorageContextManager().enable();

  context.setGlobalContextManager(contextManager);
  trace.setGlobalTracerProvider(tracerProvider);
  metrics.setGlobalMeterProvider(meterProvider);

  let stopped: Promise<void> | undefined;
  return Object.freeze({
    enabled: true,
    shutdown: () => {
      stopped ??= Promise.allSettled([tracerProvider.shutdown(), meterProvider.shutdown()]).then(
        () => {
          trace.disable();
          metrics.disable();
          context.disable();
        },
      );
      return stopped;
    },
  });
}
