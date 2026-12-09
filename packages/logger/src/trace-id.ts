// SPDX-License-Identifier: Apache-2.0
// Only depends on @opentelemetry/api, so the logger never loads the SDK. Without a registered
// tracer provider (telemetry off) there is no active span and the result is undefined.

import { trace } from '@opentelemetry/api';

/** Trace ID of the active, valid span, for correlating log lines with traces. */
export function activeTraceId(): string | undefined {
  const spanContext = trace.getActiveSpan()?.spanContext();
  return spanContext !== undefined && trace.isSpanContextValid(spanContext)
    ? spanContext.traceId
    : undefined;
}
