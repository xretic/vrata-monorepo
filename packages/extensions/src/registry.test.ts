// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  contribute,
  defineExtension,
  defineExtensionPoint,
  type ExtensionPoint,
  type VrataExtension,
} from './define.js';
import { healthContributorPoint, type HealthContributor } from './points/health-contributor.js';
import {
  communityLicense,
  licenseStatePoint,
  type LicenseStateProvider,
} from './points/license-state.js';
import { ExtensionBootstrapError, createRegistry } from './registry.js';

interface AuditSink {
  write(event: string): void;
}

const coreSink: AuditSink = { write: () => undefined };
const auditSinkV1 = defineExtensionPoint<AuditSink, 'one'>({
  id: 'audit.sink',
  version: 1,
  cardinality: 'one',
  failure: 'open',
  defaults: [coreSink],
});
const auditSinkV2 = defineExtensionPoint<AuditSink, 'one'>({
  id: 'audit.sink',
  version: 2,
  cardinality: 'one',
  failure: 'open',
  defaults: [coreSink],
});

function extension(
  name: string,
  contributes: VrataExtension['contributes'],
  entitlements: readonly string[] = [],
): VrataExtension {
  return defineExtension({ name, version: '1.0.0', requires: { entitlements }, contributes });
}

function bootstrapProblems(run: () => unknown): readonly string[] {
  try {
    run();
  } catch (error) {
    if (error instanceof ExtensionBootstrapError) return error.problems;
    throw error;
  }
  throw new Error('expected an ExtensionBootstrapError');
}

const points: readonly ExtensionPoint<unknown>[] = [auditSinkV1, healthContributorPoint];

describe('createRegistry: fail fast at bootstrap (ADR-0014)', () => {
  it('refuses a contribution to an unknown point', () => {
    const unknown = defineExtensionPoint<AuditSink, 'one'>({
      id: 'unknown.point',
      version: 1,
      cardinality: 'one',
      failure: 'open',
      defaults: [coreSink],
    });
    const found = bootstrapProblems(() =>
      createRegistry({
        points,
        extensions: [extension('@acme/x', [contribute(unknown, coreSink)])],
      }),
    );
    expect(found).toEqual(['@acme/x contributes to unknown point unknown.point@1']);
  });

  it('refuses a point version this build does not support', () => {
    const found = bootstrapProblems(() =>
      createRegistry({
        points,
        extensions: [extension('@acme/x', [contribute(auditSinkV2, coreSink)])],
      }),
    );
    expect(found).toEqual([
      '@acme/x contributes to audit.sink@2, but this build supports audit.sink@1',
    ]);
  });

  it('refuses two contributions to a single-cardinality point', () => {
    const found = bootstrapProblems(() =>
      createRegistry({
        points,
        extensions: [
          extension('@acme/a', [contribute(auditSinkV1, coreSink)]),
          extension('@acme/b', [contribute(auditSinkV1, coreSink)]),
        ],
      }),
    );
    expect(found).toEqual([
      'audit.sink@1 takes one implementation, but @acme/a and @acme/b both contribute',
    ]);
  });

  it('refuses duplicate extension names and reports every problem at once', () => {
    const found = bootstrapProblems(() =>
      createRegistry({
        points,
        extensions: [
          extension('@acme/a', []),
          extension('@acme/a', [contribute(auditSinkV2, coreSink)]),
        ],
      }),
    );
    expect(found.length).toBe(2);
  });

  it('refuses a license provider that requires entitlements', () => {
    const found = bootstrapProblems(() =>
      createRegistry({
        points,
        extensions: [
          extension('@acme/license', [contribute(licenseStatePoint, communityLicense)], ['x']),
        ],
      }),
    );
    expect(found).toEqual([
      '@acme/license provides the license state and cannot require entitlements',
    ]);
  });

  it('refuses two different points with the same id', () => {
    expect(() => createRegistry({ points: [auditSinkV1, auditSinkV2], extensions: [] })).toThrow(
      'point audit.sink is registered twice',
    );
  });
});

describe('createRegistry: resolution', () => {
  it('falls back to the core default for a one point', () => {
    const registry = createRegistry({ points, extensions: [] });
    expect(registry.resolve(auditSinkV1)).toBe(coreSink);
    expect(registry.resolve(licenseStatePoint)).toBe(communityLicense);
  });

  it('uses the active contribution for a one point', () => {
    const custom: AuditSink = { write: () => undefined };
    const registry = createRegistry({
      points,
      extensions: [extension('@acme/a', [contribute(auditSinkV1, custom)])],
    });
    expect(registry.resolve(auditSinkV1)).toBe(custom);
    expect(registry.active).toEqual(['@acme/a']);
  });

  it('collects many-point contributions in declaration order after the core defaults', () => {
    const a: HealthContributor = { name: 'a', check: () => Promise.resolve({ status: 'up' }) };
    const b: HealthContributor = { name: 'b', check: () => Promise.resolve({ status: 'up' }) };
    const registry = createRegistry({
      points,
      extensions: [
        extension('@acme/a', [contribute(healthContributorPoint, a)]),
        extension('@acme/b', [contribute(healthContributorPoint, b)]),
      ],
    });
    expect(
      registry.resolveAll(healthContributorPoint).map((contributor) => contributor.name),
    ).toEqual(['a', 'b']);
  });

  it('throws when resolving a point that is not registered', () => {
    const registry = createRegistry({ points: [], extensions: [] });
    expect(() => registry.resolve(auditSinkV1)).toThrow('audit.sink@1 is not registered');
  });
});

describe('createRegistry: entitlements (ADR-0014 rule 5, ADR-0015)', () => {
  const paid: AuditSink = { write: () => undefined };
  const needsStreaming = extension(
    '@acme/streaming',
    [contribute(auditSinkV1, paid)],
    ['audit-streaming'],
  );

  it('community: an extension needing entitlements stays inactive and the core default is used', () => {
    const registry = createRegistry({ points, extensions: [needsStreaming] });
    expect(registry.license.state).toBe('community');
    expect(registry.resolve(auditSinkV1)).toBe(coreSink);
    expect(registry.inactive).toEqual([
      { name: '@acme/streaming', missingEntitlements: ['audit-streaming'] },
    ]);
  });

  it('a license granting the entitlement activates the extension', () => {
    const license: LicenseStateProvider = {
      current: () => ({ state: 'valid', entitlements: ['audit-streaming'] }),
    };
    const registry = createRegistry({
      points,
      extensions: [
        extension('@acme/license', [contribute(licenseStatePoint, license)]),
        needsStreaming,
      ],
    });
    expect(registry.license.state).toBe('valid');
    expect(registry.resolve(auditSinkV1)).toBe(paid);
    expect(registry.inactive).toEqual([]);
  });

  it('a throwing or malformed license provider means community (fail closed for features)', () => {
    const throwing: LicenseStateProvider = {
      current: () => {
        throw new Error('broken');
      },
    };
    const malformed = { current: () => ({ state: 'valid', entitlements: 'audit-streaming' }) };
    for (const provider of [throwing, malformed as unknown as LicenseStateProvider]) {
      const registry = createRegistry({
        points,
        extensions: [
          extension('@acme/license', [contribute(licenseStatePoint, provider)]),
          needsStreaming,
        ],
      });
      expect(registry.license.state).toBe('community');
      expect(registry.resolve(auditSinkV1)).toBe(coreSink);
    }
  });
});

describe('frozen registry', () => {
  it('cannot be changed after bootstrap', () => {
    const registry = createRegistry({ points, extensions: [extension('@acme/a', [])] });
    expect(Object.isFrozen(registry)).toBe(true);
    expect(Object.isFrozen(registry.active)).toBe(true);
    expect(Object.isFrozen(registry.resolveAll(healthContributorPoint))).toBe(true);
    expect(Object.isFrozen(registry.license)).toBe(true);
    expect(() => {
      (registry.active as string[]).push('@evil/x');
    }).toThrow();
  });
});
