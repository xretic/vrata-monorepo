// SPDX-License-Identifier: Apache-2.0
// Maintenance metrics (B1.18), exported through the OpenTelemetry meter set up by
// @vrata/logger (OTLP when configured, no-op otherwise). Attributes are job names and count
// kinds only.

import { metrics } from '@opentelemetry/api';

export interface JobMetrics {
  run(job: string, outcome: 'success' | 'failure', durationMs: number): void;
  items(job: string, counts: Readonly<Record<string, number>>): void;
}

export function otelJobMetrics(): JobMetrics {
  const meter = metrics.getMeter('vrata-worker');
  const runs = meter.createCounter('vrata.maintenance.runs', {
    description: 'Maintenance job runs by job and outcome',
  });
  const duration = meter.createHistogram('vrata.maintenance.duration', {
    description: 'Maintenance job duration',
    unit: 'ms',
  });
  const items = meter.createCounter('vrata.maintenance.items', {
    description: 'Rows or events a maintenance job handled, by job and kind',
  });
  return {
    run: (job, outcome, durationMs) => {
      runs.add(1, { job, outcome });
      duration.record(durationMs, { job, outcome });
    },
    items: (job, counts) => {
      for (const [kind, value] of Object.entries(counts)) {
        if (value > 0) items.add(value, { job, kind });
      }
    },
  };
}
