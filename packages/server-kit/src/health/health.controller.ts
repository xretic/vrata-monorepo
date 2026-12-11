// SPDX-License-Identifier: Apache-2.0
// Liveness and readiness probes. Registered only through OpsModule on an internal listener, so
// a public listener has no such routes at all (SEC-NET-02, routing-and-origins.md).

import { Controller, Get, Inject, Res } from '@nestjs/common';
import { healthContributorPoint, type ExtensionRegistry } from '@vrata/extensions';
import type { FastifyReply } from 'fastify';
import { EXTENSION_REGISTRY, LIFECYCLE, type Lifecycle } from '../core.js';
import { Public } from '../http/public.decorator.js';
import { createReadinessProbe, type Readiness } from './readiness.js';

/** Per contributor; Docker's probe times out after 3 s (compose.apps.yaml). */
const CHECK_TIMEOUT_MS = 2_000;

@Controller()
export class HealthController {
  private readonly probe: () => Promise<Readiness>;

  constructor(
    @Inject(LIFECYCLE) private readonly lifecycle: Lifecycle,
    @Inject(EXTENSION_REGISTRY) registry: ExtensionRegistry,
  ) {
    this.probe = createReadinessProbe(
      registry.resolveAll(healthContributorPoint),
      CHECK_TIMEOUT_MS,
    );
  }

  // Public: container health checks call this without credentials; internal listener only.
  @Public()
  @Get('healthz')
  healthz(): { readonly status: 'up' } {
    return { status: 'up' };
  }

  // Public: same reason as /healthz. `degraded` stays 200; `down` or draining is 503.
  @Public()
  @Get('readyz')
  async readyz(@Res({ passthrough: true }) reply: FastifyReply): Promise<Readiness> {
    // Draining answers at once, without running checks against pools that are closing.
    if (this.lifecycle.isDraining()) {
      void reply.status(503);
      return { status: 'down', checks: {} };
    }
    const readiness = await this.probe();
    // Shutdown may have started while the checks ran.
    if (this.lifecycle.isDraining()) {
      void reply.status(503);
      return { ...readiness, status: 'down' };
    }
    if (readiness.status === 'down') void reply.status(503);
    return readiness;
  }
}
