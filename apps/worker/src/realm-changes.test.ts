// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import { realmChangesSubscriber } from './realm-changes.js';

const event = (payload: object, type = 'realm.changed') => ({
	id: '0190a1b2-0000-7000-8000-000000000001',
	realmId: '0190a1b2-0000-7000-8000-000000000002',
	type,
	version: 1,
	occurredAt: new Date(),
	payload,
});
const signal = new AbortController().signal;
const logger = { warn: vi.fn() };

describe('realmChangesSubscriber (B1.7)', () => {
	it('passes the slug on, and nothing else', async () => {
		const publish = vi.fn(() => Promise.resolve(1));
		const subscriber = realmChangesSubscriber({ publish, logger });
		expect(subscriber.handles).toEqual(['realm.changed']);
		await subscriber.handle(event({ slug: 'acme' }), signal);
		expect(publish.mock.calls).toEqual([['vrata:realm-changed', 'acme']]);
	});

	it('fails, so that the relay repeats it, when Valkey is away or the event is not one', async () => {
		const publish = vi.fn(() => Promise.reject(new Error('valkey is not connected')));
		const subscriber = realmChangesSubscriber({ publish, logger });
		await expect(subscriber.handle(event({ slug: 'acme' }), signal)).rejects.toThrow('valkey');
		await expect(subscriber.handle(event({ slug: 'a', more: 1 }), signal)).rejects.toThrow(
			'invalid_payload',
		);
		expect(publish).toHaveBeenCalledOnce();
		expect(logger.warn).toHaveBeenCalledOnce();
		expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('connected');
	});
});
