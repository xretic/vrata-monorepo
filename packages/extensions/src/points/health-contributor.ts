// SPDX-License-Identifier: Apache-2.0
// health.contributor@1 (ADR-0014 catalog). Contributors are reported by /readyz on the internal
// listener. The core DB and Valkey checks are added with the services that own those clients
// (B0.4, B0.5); B0.9 only defines the point.

import { defineExtensionPoint } from '../define.js';

export interface HealthResult {
  readonly status: 'up' | 'degraded' | 'down';
  /** Short, non-sensitive detail: never connection strings, hosts or credentials. */
  readonly detail?: string;
}

export interface HealthContributor {
  readonly name: string;
  check(): Promise<HealthResult>;
}

export const healthContributorPoint = defineExtensionPoint<HealthContributor, 'many'>({
  id: 'health.contributor',
  version: 1,
  cardinality: 'many',
  // A throwing check is reported as `down` for that contributor; it does not crash the probe.
  failure: 'open',
  defaults: [],
});
