// SPDX-License-Identifier: Apache-2.0

/** Where a request came from, for the audit event it leaves (SEC-DATA-05). */
export interface RequestContext {
	readonly ip?: string;
	readonly userAgent?: string;
}

/** Only the known fields; the user agent is the client's own text, so its length is bounded. */
export function context(input: RequestContext): RequestContext {
	return {
		...(input.ip === undefined ? {} : { ip: input.ip }),
		...(input.userAgent === undefined ? {} : { userAgent: input.userAgent.slice(0, 512) }),
	};
}
