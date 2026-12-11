// SPDX-License-Identifier: Apache-2.0
// Singletons a service shares between its listeners. The service's bootstrap creates them once
// and every Nest application of the process receives the same instances, so two listeners
// never disagree.

import type { Provider } from '@nestjs/common';
import type { ExtensionRegistry } from '@vrata/extensions';
import type { Logger, Telemetry } from '@vrata/logger';

export const LIFECYCLE = Symbol('LIFECYCLE');
export const EXTENSION_REGISTRY = Symbol('EXTENSION_REGISTRY');
export const TELEMETRY = Symbol('TELEMETRY');

/** Process lifecycle as seen by the readiness probe. */
export class Lifecycle {
  #draining = false;

  /** A method, not a getter: the value changes while callers await. */
  isDraining(): boolean {
    return this.#draining;
  }

  /** Called once shutdown starts: /readyz turns 503 so no new traffic is routed here. */
  startDraining(): void {
    this.#draining = true;
  }
}

/** What every service has, whatever its configuration type. */
export interface ServiceCore {
  readonly logger: Logger;
  readonly registry: ExtensionRegistry;
  readonly lifecycle: Lifecycle;
  readonly telemetry: Telemetry;
}

/**
 * Injection tokens for the shared singletons. Only what a controller injects today is
 * provided; config and logger tokens arrive with their first consumer. Telemetry is provided by
 * OpsModule only, so a public listener can never read the metrics.
 */
export function coreProviders(core: ServiceCore): Provider[] {
  return [
    { provide: LIFECYCLE, useValue: core.lifecycle },
    { provide: EXTENSION_REGISTRY, useValue: core.registry },
  ];
}
