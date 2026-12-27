// SPDX-License-Identifier: Apache-2.0
// SEC-API-04: a headless sign-in between its password and its second factor. The site gets 256 random
// bits; what they stand for stays here: the account, the site, the PKCE challenge and when the
// password was checked. The table deletes the row when the user is signed out everywhere, and the
// time of the password check makes a row written during that worthless too (SEC-AUTH-07).

import { headlessPendingSignIn, type HeadlessPendingSignIn } from '@vrata/contracts/headless';
import { randomToken } from '@vrata/crypto';
import { AlreadyConsumedError } from '@vrata/db';
import type { HeadlessSite } from './client.guard.js';

const LIFETIME_SECONDS = 600;

type PendingSignIn = Omit<HeadlessPendingSignIn, 'clientId' | 'exp'>;

const now = () => Math.floor(Date.now() / 1000);

export async function openAuthSession(
	{ realm, client }: HeadlessSite,
	pending: PendingSignIn,
): Promise<string> {
	const id = randomToken();
	const payload = { ...pending, clientId: client.clientId, exp: now() + LIFETIME_SECONDS };
	await realm.authSessions.upsert(id, payload, LIFETIME_SECONDS);
	return id;
}

/** Undefined when it is unknown, over, used or another site's: the caller cannot tell which. */
export async function findAuthSession(
	{ realm, client }: HeadlessSite,
	id: string,
): Promise<PendingSignIn | undefined> {
	const payload = await realm.authSessions.find(id);
	if (payload === undefined || payload.consumed !== undefined) return undefined;
	const { clientId, exp, ...pending } = headlessPendingSignIn.parse(payload);
	return clientId === client.clientId && exp > now() ? pending : undefined;
}

/** Ends it; false when another request with the same one was faster. */
export async function closeAuthSession({ realm }: HeadlessSite, id: string): Promise<boolean> {
	try {
		await realm.authSessions.consume(id);
		return true;
	} catch (error) {
		if (error instanceof AlreadyConsumedError) return false;
		throw error;
	}
}
