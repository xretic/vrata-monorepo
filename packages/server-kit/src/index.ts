// SPDX-License-Identifier: Apache-2.0
// Public API of @vrata/server-kit. Services import from here only.

export { coreProviders, EXTENSION_REGISTRY, LIFECYCLE, Lifecycle, TELEMETRY } from './core.js';
export type { ServiceCore } from './core.js';
export { HealthController } from './health/health.controller.js';
export { MetricsController } from './health/metrics.controller.js';
export { OpsModule } from './health/ops.module.js';
export { checkReadiness, createReadinessProbe } from './health/readiness.js';
export type { Readiness } from './health/readiness.js';
export { errorCodeFor, UniformErrorFilter } from './http/exception.filter.js';
export { createHttpApp, fastifyOptions } from './http/http-app.js';
export type { HttpAppOptions } from './http/http-app.js';
export { IS_PUBLIC, Public } from './http/public.decorator.js';
export { createRequestIdGenerator } from './http/request-id.js';
export { startService } from './service.js';
export type { ListenerSpec, RunningService, StartServiceOptions } from './service.js';
export { createSignalHandler } from './shutdown.js';
export type { Closable, SignalHandlerOptions } from './shutdown.js';
