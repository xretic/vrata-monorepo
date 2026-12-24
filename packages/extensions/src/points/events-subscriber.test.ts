// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { contribute, defineExtension } from '../define.js';
import { createRegistry } from '../registry.js';
import { eventsSubscriberPoint, type EventSubscriber } from './events-subscriber.js';

const subscriber = (name: string): EventSubscriber => ({
  name,
  handles: ['user.created'],
  handle: () => Promise.resolve(),
});

describe('events.subscriber@1', () => {
  it('collects every contributed subscriber', () => {
    expect(eventsSubscriberPoint.id).toBe('events.subscriber');
    expect(eventsSubscriberPoint.version).toBe(1);
    const registry = createRegistry({
      points: [eventsSubscriberPoint],
      extensions: [
        defineExtension({
          name: '@acme/siem',
          version: '1.0.0',
          requires: { entitlements: [] },
          contributes: [contribute(eventsSubscriberPoint, subscriber('siem'))],
        }),
      ],
    });
    expect(registry.resolveAll(eventsSubscriberPoint).map((s) => s.name)).toEqual(['siem']);
  });

  it('has no subscribers when nothing contributes (the core e-mail subscriber is B1.17)', () => {
    const registry = createRegistry({ points: [eventsSubscriberPoint], extensions: [] });
    expect(registry.resolveAll(eventsSubscriberPoint)).toEqual([]);
  });
});
