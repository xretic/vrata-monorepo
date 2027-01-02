// SPDX-License-Identifier: Apache-2.0
import { Writable } from 'node:stream';
import type { OutboxBacklog } from '@vrata/db';
import { createLogger, startTelemetry } from '@vrata/logger';
import { describe, expect, it, vi } from 'vitest';
import { observeOutbox } from './outbox-metrics.js';
import { runOutbox } from './outbox-report.js';

const entry = (over: Partial<OutboxBacklog> = {}): OutboxBacklog => ({
	type: 'user.password_changed',
	waiting: 2,
	dead: 0,
	oldestWaitingSeconds: 40,
	...over,
});

describe('runOutbox', () => {
	async function run(args: readonly string[], backlog: readonly OutboxBacklog[]) {
		const lines: string[] = [];
		const retry = vi.fn(() => Promise.resolve(3));
		const discard = vi.fn(() => Promise.resolve(2));
		const code = await runOutbox(args, {
			backlog: () => Promise.resolve(backlog),
			retry,
			discard,
			out: (line) => lines.push(line),
			err: (line) => lines.push(`err ${line}`),
		});
		return {
			code,
			text: lines.join('\n'),
			retried: retry.mock.calls.length,
			dropped: discard.mock.calls.length,
		};
	}

	it('reports without changing anything', async () => {
		expect(await run([], [])).toMatchObject({ code: 0, retried: 0 });
		expect(await run([], [entry()])).toMatchObject({
			code: 0,
			text: 'user.password_changed: 2 waiting, the oldest for 40 s; 0 dead',
		});
		const dead = await run([], [entry({ waiting: 0, dead: 5 })]);
		expect([dead.code, dead.retried]).toEqual([1, 0]);
		expect(dead.text).toContain('user.password_changed: 0 waiting; 5 dead');
		expect(dead.text).toContain('Fix that first, then run this with --retry');
	});

	it('starts dead events again when told to', async () => {
		const { code, text, retried } = await run(['--retry'], []);
		expect([code, retried]).toEqual([0, 1]);
		expect(text).toContain('3 dead event(s)');
	});

	it('drops dead events when told to', async () => {
		const { code, text, retried, dropped } = await run(['--discard'], []);
		expect([code, retried, dropped]).toEqual([0, 0, 1]);
		expect(text).toContain('2 dead event(s) are gone');
	});

	it.each([[['--rety']], [['--retry', '--retry']], [['--retry', '--discard']], [['all']]])(
		'refuses %j',
		async (args) => {
			expect(await run(args, [])).toMatchObject({ code: 2, retried: 0, dropped: 0 });
		},
	);
});

describe('observeOutbox', () => {
	it('serves the backlog as it is at the scrape, and survives a database that is down', async () => {
		const log: string[] = [];
		const logger = createLogger({
			service: 'worker-test',
			level: 'info',
			destination: new Writable({
				write: (chunk: Buffer, _encoding, done) => {
					log.push(chunk.toString('utf8'));
					done();
				},
			}),
		});
		const telemetry = startTelemetry({
			service: 'worker-test',
			otlpEndpoint: undefined,
			logger,
		});
		try {
			const backlog = vi.fn(() =>
				Promise.resolve([entry({ dead: 4 }), entry({ type: 'user.x' })]),
			);
			const stop = observeOutbox(backlog, logger);
			const first = await telemetry.scrapeMetrics();
			expect(first).toMatch(
				/vrata_outbox_events\{[^}]*type="user\.password_changed"[^}]*state="dead"[^}]*\} 4/,
			);
			expect(first).toMatch(/vrata_outbox_oldest_waiting\S* 40/);

			backlog.mockRejectedValueOnce(new Error('database down'));
			await telemetry.scrapeMetrics();
			expect(log.join('')).toContain('outbox metrics unavailable');

			const calls = backlog.mock.calls.length;
			stop();
			await telemetry.scrapeMetrics();
			expect(backlog.mock.calls.length).toBe(calls);
		} finally {
			await telemetry.shutdown();
		}
	});
});
