// SPDX-License-Identifier: Apache-2.0
// Liveness and readiness probes. Registered only in InternalModule, so the public listener has
// no such routes at all (SEC-NET-02, routing-and-origins.md).

import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { LIFECYCLE, type Lifecycle } from '../core/core.js';
import { Public } from '../http/public.decorator.js';

interface ProbeResult {
  readonly status: 'up' | 'down';
}

@Controller()
export class HealthController {
  constructor(@Inject(LIFECYCLE) private readonly lifecycle: Lifecycle) {}

  // Public: container health checks call this without credentials; internal listener only.
  @Public()
  @Get('healthz')
  healthz(): ProbeResult {
    return { status: 'up' };
  }

  // Public: same reason as /healthz. Health contributors (DB, Valkey) join in B0.4a2.
  @Public()
  @Get('readyz')
  readyz(@Res({ passthrough: true }) reply: FastifyReply): ProbeResult {
    if (this.lifecycle.draining) {
      void reply.status(503);
      return { status: 'down' };
    }
    return { status: 'up' };
  }
}
