// SPDX-License-Identifier: Apache-2.0

/** Where a request came from, for the audit event it leaves (SEC-DATA-05). */
export interface RequestContext {
	readonly ip?: string;
	readonly userAgent?: string;
	/** The client that made the request through the headless API; `ip` is what it says (SEC-API-05). */
	readonly headlessClientId?: string;
}

/** Only the known fields; the user agent is the client's own text, so its length is bounded. */
export function context(input: RequestContext): Pick<RequestContext, 'ip' | 'userAgent'> {
	return {
		...(input.ip === undefined ? {} : { ip: input.ip }),
		...(input.userAgent === undefined ? {} : { userAgent: input.userAgent.slice(0, 512) }),
	};
}

/** For the `details` of the event, as the sign-in events have them. */
export function viaSite({ headlessClientId }: RequestContext) {
	return headlessClientId === undefined ? {} : { client_id: headlessClientId, headless: true };
}

/** For the event that asks for a mail with a link: which site it is for (SEC-API-06). */
export function mailFor(userId: string, { headlessClientId }: RequestContext) {
	return headlessClientId === undefined ? { userId } : { userId, clientId: headlessClientId };
}
