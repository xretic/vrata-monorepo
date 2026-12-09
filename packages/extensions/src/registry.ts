// SPDX-License-Identifier: Apache-2.0
// The extension registry (ADR-0014): built once during bootstrap from a list fixed in source
// code, validated (fail fast), then frozen. Services resolve each point from it and fall back to
// the core default.

import type { Contribution, ExtensionPoint, VrataExtension } from './define.js';
import {
  LICENSE_STATES,
  communityLicense,
  licenseStatePoint,
  type LicenseState,
  type LicenseStateProvider,
} from './points/license-state.js';

/** Thrown at bootstrap when the extension list does not fit the points of this build. */
export class ExtensionBootstrapError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Extension bootstrap failed:\n- ${problems.join('\n- ')}`);
    this.name = 'ExtensionBootstrapError';
    this.problems = Object.freeze([...problems]);
  }
}

export interface InactiveExtension {
  readonly name: string;
  readonly missingEntitlements: readonly string[];
}

export interface ExtensionRegistry {
  /** The implementation of a `one` point: the active contribution, or the core default. */
  resolve<T>(point: ExtensionPoint<T, 'one'>): T;
  /** All implementations of a `many` point: core defaults first, then active contributions. */
  resolveAll<T>(point: ExtensionPoint<T, 'many'>): readonly T[];
  /** License state at bootstrap. */
  readonly license: LicenseState;
  readonly active: readonly string[];
  /** Extensions whose entitlements the license does not cover (ADR-0014 rule 5). */
  readonly inactive: readonly InactiveExtension[];
}

export interface RegistryOptions {
  /** Points this build supports. `license.state@1` is always included. */
  readonly points: readonly ExtensionPoint<unknown>[];
  /** Fixed in source code at build time (ADR-0014 rule 1). */
  readonly extensions: readonly VrataExtension[];
}

const COMMUNITY_STATE = communityLicense.current();

function isLicenseStateProvider(value: unknown): value is LicenseStateProvider {
  return (
    typeof value === 'object' &&
    value !== null &&
    'current' in value &&
    typeof value.current === 'function'
  );
}

function isLicenseState(value: unknown): value is LicenseState {
  if (typeof value !== 'object' || value === null) return false;
  if (!('state' in value) || !('entitlements' in value)) return false;
  const { state, entitlements } = value;
  return (
    LICENSE_STATES.some((name) => name === state) &&
    Array.isArray(entitlements) &&
    entitlements.every((entitlement) => typeof entitlement === 'string')
  );
}

/** Reads the license state; any failure means `community` (fail closed for enterprise features). */
function readLicense(provider: unknown): LicenseState {
  if (!isLicenseStateProvider(provider)) return COMMUNITY_STATE;
  try {
    const state = provider.current();
    if (!isLicenseState(state)) return COMMUNITY_STATE;
    return Object.freeze({
      state: state.state,
      entitlements: Object.freeze([...state.entitlements]),
    });
  } catch {
    return COMMUNITY_STATE;
  }
}

function collectPoints(points: readonly ExtensionPoint<unknown>[], problems: string[]) {
  const byId = new Map<string, ExtensionPoint<unknown>>();
  for (const point of [licenseStatePoint, ...points]) {
    const existing = byId.get(point.id);
    if (existing !== undefined && existing !== point) {
      problems.push(`point ${point.id} is registered twice (${existing.key} and ${point.key})`);
    }
    byId.set(point.id, point);
  }
  return byId;
}

function validateExtensions(
  extensions: readonly VrataExtension[],
  points: ReadonlyMap<string, ExtensionPoint<unknown>>,
  problems: string[],
): void {
  const names = new Set<string>();
  const singleOwners = new Map<string, string>();
  for (const extension of extensions) {
    if (extension.name.trim() === '') problems.push('an extension has an empty name');
    if (names.has(extension.name)) problems.push(`extension ${extension.name} is listed twice`);
    names.add(extension.name);

    for (const { point } of extension.contributes) {
      const known = points.get(point.id);
      if (known === undefined) {
        problems.push(`${extension.name} contributes to unknown point ${point.key}`);
        continue;
      }
      if (known.version !== point.version) {
        problems.push(
          `${extension.name} contributes to ${point.key}, but this build supports ${known.key}`,
        );
        continue;
      }
      if (known.id === licenseStatePoint.id && extension.requires.entitlements.length > 0) {
        problems.push(
          `${extension.name} provides the license state and cannot require entitlements`,
        );
      }
      if (known.cardinality === 'one') {
        const owner = singleOwners.get(known.id);
        if (owner === undefined) {
          singleOwners.set(known.id, extension.name);
        } else {
          problems.push(
            `${known.key} takes one implementation, but ${owner} and ${extension.name} both contribute`,
          );
        }
      }
    }
  }
}

function contributionsTo(
  extensions: readonly VrataExtension[],
  point: ExtensionPoint<unknown>,
): Contribution<unknown>[] {
  return extensions.flatMap((extension) =>
    extension.contributes.filter((contribution) => contribution.point.id === point.id),
  );
}

/**
 * Validates the extension list against the supported points and freezes the result. Throws
 * `ExtensionBootstrapError` listing every problem: unknown point, unsupported point version, two
 * contributions to a `one` point, duplicate extension names.
 */
export function createRegistry(options: RegistryOptions): ExtensionRegistry {
  const problems: string[] = [];
  const points = collectPoints(options.points, problems);
  validateExtensions(options.extensions, points, problems);
  if (problems.length > 0) throw new ExtensionBootstrapError(problems);

  const license = readLicense(
    contributionsTo(options.extensions, licenseStatePoint)[0]?.implementation,
  );
  const granted = new Set(license.entitlements);
  const active: VrataExtension[] = [];
  const inactive: InactiveExtension[] = [];
  for (const extension of options.extensions) {
    const missing = extension.requires.entitlements.filter(
      (entitlement) => !granted.has(entitlement),
    );
    if (missing.length === 0) active.push(extension);
    else
      inactive.push(
        Object.freeze({ name: extension.name, missingEntitlements: Object.freeze(missing) }),
      );
  }

  const implementations = new Map<string, readonly unknown[]>();
  for (const point of points.values()) {
    const contributed = contributionsTo(active, point).map(
      (contribution) => contribution.implementation,
    );
    const resolved =
      point.cardinality === 'one'
        ? [contributed[0] ?? point.defaults[0]]
        : [...point.defaults, ...contributed];
    implementations.set(point.key, Object.freeze(resolved));
  }

  function lookup(point: ExtensionPoint<unknown>): readonly unknown[] {
    const found = implementations.get(point.key);
    if (found === undefined) {
      throw new Error(`Extension point ${point.key} is not registered in this build`);
    }
    return found;
  }

  return Object.freeze({
    // The type parameter is guaranteed by contribute<T>() and defineExtensionPoint<T>().
    resolve: <T>(point: ExtensionPoint<T, 'one'>): T => lookup(point)[0] as T,
    resolveAll: <T>(point: ExtensionPoint<T, 'many'>): readonly T[] =>
      lookup(point) as readonly T[],
    license,
    active: Object.freeze(active.map((extension) => extension.name)),
    inactive: Object.freeze(inactive),
  });
}
