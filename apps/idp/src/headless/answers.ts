// SPDX-License-Identifier: Apache-2.0
// Shared by the controllers of the headless API: error answers, and who is asking.

import type { HeadlessError, HeadlessErrorCode } from '@vrata/contracts/headless';
import type { RequestContext } from '@vrata/db';
import type { FastifyReply } from 'fastify';
import type { HeadlessSite } from './client.guard.js';

export function fail(reply: FastifyReply, status: number, error: HeadlessErrorCode): HeadlessError {
	void reply.status(status);
	return { error };
}

/**
 * For limits and sign-in events. `ip` is what the site says (SEC-API-05). The User-Agent of the
 * request is the one of the site's server, so nothing records it.
 */
export const fromSite = ({ realm, client }: HeadlessSite, ip: string) => ({
	realmId: realm.realmId,
	clientId: client.clientId,
	ip,
	headless: true as const,
});

/** The same for the storage. */
export const requestOf = ({ client }: HeadlessSite, ip: string): RequestContext => ({
	ip,
	headlessClientId: client.clientId,
});
