// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { contribute, defineExtension, defineExtensionPoint } from './define.js';

interface Sink {
  write(event: string): void;
}
const sink: Sink = { write: () => undefined };

describe('defineExtensionPoint', () => {
  it('builds a frozen point with its key', () => {
    const point = defineExtensionPoint<Sink, 'one'>({
      id: 'audit.sink',
      version: 1,
      cardinality: 'one',
      failure: 'open',
      defaults: [sink],
    });
    expect(point.key).toBe('audit.sink@1');
    expect(Object.isFrozen(point)).toBe(true);
    expect(Object.isFrozen(point.defaults)).toBe(true);
  });

  it.each(['audit', 'Audit.sink', 'audit..sink', '1audit.sink', 'audit.sink!'])(
    'refuses id %s',
    (id) => {
      expect(() =>
        defineExtensionPoint<Sink, 'many'>({
          id,
          version: 1,
          cardinality: 'many',
          failure: 'open',
          defaults: [],
        }),
      ).toThrow('must be dotted lower-case');
    },
  );

  it.each([0, -1, 1.5])('refuses version %s', (version) => {
    expect(() =>
      defineExtensionPoint<Sink, 'many'>({
        id: 'audit.sink',
        version,
        cardinality: 'many',
        failure: 'open',
        defaults: [],
      }),
    ).toThrow('version must be a positive integer');
  });

  it('requires exactly one core default for a one point (ADR-0014 rule 3)', () => {
    for (const defaults of [[], [sink, sink]]) {
      expect(() =>
        defineExtensionPoint<Sink, 'one'>({
          id: 'audit.sink',
          version: 1,
          cardinality: 'one',
          failure: 'open',
          defaults,
        }),
      ).toThrow('exactly one core default');
    }
  });
});

describe('defineExtension and contribute', () => {
  it('freeze what they return', () => {
    const point = defineExtensionPoint<Sink, 'many'>({
      id: 'audit.sink',
      version: 1,
      cardinality: 'many',
      failure: 'open',
      defaults: [],
    });
    const contribution = contribute(point, sink);
    const extension = defineExtension({
      name: '@acme/x',
      version: '1.0.0',
      requires: { entitlements: ['x'] },
      contributes: [contribution],
    });
    expect(Object.isFrozen(contribution)).toBe(true);
    expect(Object.isFrozen(extension)).toBe(true);
    expect(Object.isFrozen(extension.contributes)).toBe(true);
    expect(Object.isFrozen(extension.requires.entitlements)).toBe(true);
  });
});
