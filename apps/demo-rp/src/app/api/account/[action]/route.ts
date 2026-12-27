// SPDX-License-Identifier: Apache-2.0
import { readJsonWrite } from '@vrata/next-kit';
import { z } from 'zod';
import type { AccountAnswer } from '../../../../account-answer';
import { getConfig } from '../../../../server/config';
import { accountStep, confirmCode, signIn } from '../../../../server/headless';

const email = z.string().max(254);
const password = z.string().max(1_024);
const token = z.string().max(255);

/** CSRF: JSON from our own pages only (`Origin`), as for every other write of this app. */
function action<S extends z.ZodType>(
	schema: S,
	run: (input: z.output<S>) => Promise<AccountAnswer>,
) {
	return async (request: Request): Promise<AccountAnswer> => {
		const write = await readJsonWrite(request, getConfig().publicDemoUrl, schema);
		return write.ok ? run(write.value) : { error: 'invalid_request' };
	};
}

const ACTIONS = new Map([
	['sign-in', action(z.strictObject({ email, password }), signIn)],
	['code', action(z.strictObject({ code: z.string().max(20) }), confirmCode)],
	[
		'register',
		action(z.strictObject({ email, password }), (input) => accountStep('register', input)),
	],
	[
		'verify-email',
		action(z.strictObject({ token, password }), (input) => accountStep('verify-email', input)),
	],
	[
		'forgot-password',
		action(z.strictObject({ email }), (input) => accountStep('password-reset/request', input)),
	],
	[
		'reset-password',
		action(z.strictObject({ token, password }), (input) =>
			accountStep('password-reset/complete', input),
		),
	],
]);

export async function POST(request: Request, { params }: RouteContext<'/api/account/[action]'>) {
	const run = ACTIONS.get((await params).action);
	if (run === undefined) return Response.json({ error: 'not_found' }, { status: 404 });
	let answer: AccountAnswer;
	try {
		answer = await run(request);
	} catch (error) {
		// The name only: a message can hold parts of what the person typed.
		console.error(`account form failed: ${error instanceof Error ? error.name : 'unknown'}`);
		return Response.json({ error: 'unavailable' }, { status: 502 });
	}
	return Response.json(answer, { status: 'error' in answer ? 400 : 200 });
}
