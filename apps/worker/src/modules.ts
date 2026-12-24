// SPDX-License-Identifier: Apache-2.0
// The worker's only HTTP surface is health on :3002 (internal network only, SEC-NET-02). Queue
// consumers (BullMQ on Valkey) start next to it: maintenance (B1.18), e-mail (B1.17).

import { Module, type DynamicModule } from '@nestjs/common';
import type { HealthContributor } from '@vrata/extensions';
import { HealthModule, type MetricsSource } from '@vrata/server';

@Module({})
export class WorkerModule {
  static forRoot(
    contributors: readonly HealthContributor[],
    metrics?: MetricsSource,
  ): DynamicModule {
    return { module: WorkerModule, imports: [HealthModule.forRoot(contributors, metrics)] };
  }
}
