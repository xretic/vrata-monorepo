// SPDX-License-Identifier: Apache-2.0
// Singletons shared by the public and the internal application. bootstrap.ts creates them once
// and both apps receive the same instances, so the two listeners never disagree.

import type { Provider } from '@nestjs/common';
import type { IdpConfig } from '@vrata/config';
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

export interface CoreServices {
  readonly config: IdpConfig;
  readonly logger: Logger;
  readonly registry: ExtensionRegistry;
  readonly lifecycle: Lifecycle;
  readonly telemetry: Telemetry;
}

/**
 * Injection tokens for the shared singletons. Only what a controller injects today is
 * provided; config and logger tokens arrive with their first consumer.
 */
export function coreProviders(core: CoreServices): Provider[] {
  return [
    { provide: LIFECYCLE, useValue: core.lifecycle },
    { provide: EXTENSION_REGISTRY, useValue: core.registry },
    { provide: TELEMETRY, useValue: core.telemetry },
  ];
}
