// SPDX-License-Identifier: Apache-2.0
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { createLogger } from '@vrata/logger';
import { describe, expect, it, vi } from 'vitest';
import { listenForChanges } from './invalidations.js';

const lines: string[] = [];
const logger = createLogger({
	service: 'idp-test',
	level: 'info',
	destination: new Writable({
		write: (chunk: Buffer, _encoding, done) => {
			lines.push(chunk.toString());
			done();
		},
	}),
});

class FakeConnection extends EventEmitter {
	readonly subscribe = vi.fn<(channel: string) => Promise<number>>(() => Promise.resolve(1));
	readonly disconnect = vi.fn();
}

const CHANNEL = 'vrata:realm-changed';
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('listenForChanges (B1.7)', () => {
	it('passes on which realm changed, until nobody listens', async () => {
		const connection = new FakeConnection();
		const source = listenForChanges(connection, logger);
		const heard = vi.fn();
		const stop = source.subscribe(heard);
		connection.emit('ready');
		await settled();
		expect(connection.subscribe).toHaveBeenCalledWith(CHANNEL);
		heard.mockClear();
		connection.emit('message', 'vrata:other', 'acme');
		connection.emit('message', CHANNEL, 'acme');
		expect(heard.mock.calls).toEqual([['acme']]);
		stop();
		connection.emit('message', CHANNEL, 'acme');
		expect(heard).toHaveBeenCalledOnce();
		source.close();
		expect(connection.disconnect).toHaveBeenCalledOnce();
	});

	it('A21: reads every realm again after each connection, since messages may be lost', async () => {
		const connection = new FakeConnection();
		const heard = vi.fn();
		listenForChanges(connection, logger).subscribe(heard);
		connection.emit('ready');
		await settled();
		connection.emit('ready');
		await settled();
		expect(connection.subscribe).toHaveBeenCalledTimes(2);
		expect(heard.mock.calls).toEqual([[undefined], [undefined]]);
	});

	it('SEC-DATA-03: goes on without Valkey and logs no arguments of a command', async () => {
		const connection = new FakeConnection();
		const heard = vi.fn();
		listenForChanges(connection, logger).subscribe(heard);
		const error = Object.assign(new Error('AUTH failed'), { args: ['vrata', 'the-password'] });
		connection.emit('error', error);
		connection.subscribe.mockRejectedValueOnce(error);
		connection.emit('ready');
		await settled();
		expect(heard).not.toHaveBeenCalled();
		expect(lines).toHaveLength(2);
		expect(lines.join('')).not.toContain('the-password');
		expect(lines.join('')).not.toContain('AUTH');
	});
});
