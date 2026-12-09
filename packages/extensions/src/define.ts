// SPDX-License-Identifier: Apache-2.0
// Extension points (ADR-0014). Enterprise features plug into the core at build time through
// these typed seams; nothing is ever loaded from a path, URL or environment variable.

/** `one`: a strategy with exactly one implementation. `many`: any number of contributors. */
export type Cardinality = 'one' | 'many';

/**
 * What callers do when an implementation throws (ADR-0014 rule 4). `closed`: deny or fall back
 * to the safe core behaviour (security decisions). `open`: carry on without it (observability
 * and integration sinks); it must never block a sign-in.
 */
export type FailureMode = 'closed' | 'open';

export interface ExtensionPoint<T, C extends Cardinality = Cardinality> {
  /** Dotted name, for example `license.state`. */
  readonly id: string;
  /** Interface version; a breaking change to `T` needs a new version (ADR-0016). */
  readonly version: number;
  /** `id@version`, as written in docs and errors. */
  readonly key: string;
  readonly cardinality: C;
  readonly failure: FailureMode;
  /**
   * Core implementations: exactly one for `one` points (ADR-0014 rule 3: every point has a core
   * default), any number for `many` points.
   */
  readonly defaults: readonly T[];
}

const POINT_ID = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+$/;

/**
 * Defines an extension point. Invalid definitions are programming errors and throw.
 * Give both type parameters: `defineExtensionPoint<HealthContributor, 'many'>({ ... })`.
 */
export function defineExtensionPoint<T, C extends Cardinality>(spec: {
  readonly id: string;
  readonly version: number;
  readonly cardinality: C;
  readonly failure: FailureMode;
  readonly defaults: readonly T[];
}): ExtensionPoint<T, C> {
  if (!POINT_ID.test(spec.id)) {
    throw new Error(
      `Extension point id "${spec.id}" must be dotted lower-case, like license.state`,
    );
  }
  if (!Number.isInteger(spec.version) || spec.version < 1) {
    throw new Error(`Extension point ${spec.id}: version must be a positive integer`);
  }
  if (spec.cardinality === 'one' && spec.defaults.length !== 1) {
    throw new Error(`Extension point ${spec.id}: a 'one' point needs exactly one core default`);
  }
  return Object.freeze({
    ...spec,
    key: `${spec.id}@${String(spec.version)}`,
    defaults: Object.freeze([...spec.defaults]),
  });
}

export interface Contribution<T> {
  readonly point: ExtensionPoint<T>;
  readonly implementation: T;
}

/** Type-checked contribution: the implementation must match the point's interface. */
export function contribute<T>(point: ExtensionPoint<T>, implementation: T): Contribution<T> {
  return Object.freeze({ point, implementation });
}

export interface VrataExtension {
  /** Unique package-like name, for example `@vrata/ee-audit-streaming`. */
  readonly name: string;
  readonly version: string;
  /** License entitlements the extension needs (ADR-0015); empty for core-only extensions. */
  readonly requires: { readonly entitlements: readonly string[] };
  readonly contributes: readonly Contribution<unknown>[];
}

/** Identity helper that freezes the extension description. */
export function defineExtension(extension: VrataExtension): VrataExtension {
  return Object.freeze({
    ...extension,
    requires: Object.freeze({ entitlements: Object.freeze([...extension.requires.entitlements]) }),
    contributes: Object.freeze([...extension.contributes]),
  });
}
