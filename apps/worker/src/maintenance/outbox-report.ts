// SPDX-License-Identifier: Apache-2.0
// `outbox [--retry | --discard]` for the operator: what waits, what is dead, and a new start or an end for the dead
// ones.
// Prints types and counts, never who an event is about.

import type { OutboxBacklog } from '@vrata/db';

export interface OutboxDeps {
	backlog(): Promise<readonly OutboxBacklog[]>;
	retry(): Promise<number>;
	discard(): Promise<number>;
	out(line: string): void;
	err(line: string): void;
}

const RETRY = '--retry';
const DISCARD = '--discard';

/** Exit code: 0 nothing is dead (any more), 1 dead events are left, 2 wrong usage. */
export async function runOutbox(args: readonly string[], deps: OutboxDeps): Promise<number> {
	const [command] = args;
	if (args.length > 1 || (command !== undefined && command !== RETRY && command !== DISCARD)) {
		deps.err(`usage: outbox [${RETRY} | ${DISCARD}]`);
		return 2;
	}
	if (command === DISCARD) {
		deps.out(`${String(await deps.discard())} dead event(s) are gone for good.`);
		return 0;
	}
	if (command === RETRY) {
		const started = await deps.retry();
		deps.out(
			`${String(started)} dead event(s) will be delivered again, beginning within seconds.`,
		);
		return 0;
	}
	const backlog = await deps.backlog();
	if (backlog.length === 0) {
		deps.out('Nothing waits: every event was delivered.');
		return 0;
	}
	for (const { type, waiting, dead, oldestWaitingSeconds } of backlog) {
		const age = waiting === 0 ? '' : `, the oldest for ${String(oldestWaitingSeconds)} s`;
		deps.out(`${type}: ${String(waiting)} waiting${age}; ${String(dead)} dead`);
	}
	const dead = backlog.reduce((sum, entry) => sum + entry.dead, 0);
	if (dead === 0) return 0;
	deps.out('');
	deps.out(`Dead events are not tried any more. The log of the worker says why they failed.`);
	deps.out(
		`Fix that first, then run this with ${RETRY}. What can never work goes with ${DISCARD}.`,
	);
	return 1;
}
