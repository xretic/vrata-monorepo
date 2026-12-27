// SPDX-License-Identifier: Apache-2.0
// The idp side of the oidc_payloads adapter. A code or refresh token consumed by two parallel
// requests is refused to the loser like a reused one (SEC-PROT-04/05): the database layer has
// already revoked the grant, this file only turns that into the protocol's `invalid_grant`.

import { AlreadyConsumedError, type OidcAdapter } from '@vrata/db';
import { errors, type Adapter } from 'oidc-provider';

/**
 * The model of a headless sign-in that waits for its second factor (SEC-API-04). It is ours, not
 * oidc-provider's, but lives in the same table: hashed ID, encrypted payload, deleted with the
 * sessions and tokens of its account.
 */
export const AUTH_SESSION_MODEL = 'HeadlessSession';

const NUL = String.fromCharCode(0);

function hasNul(value: unknown): boolean {
	if (typeof value === 'string') return value.includes(NUL);
	if (Array.isArray(value)) return value.some(hasNul);
	return typeof value === 'object' && value !== null && Object.values(value).some(hasNul);
}

/**
 * PostgreSQL stores no NUL character in text or JSON. Request parameters (`state=%00`,
 * `code=%00`) reach the storage unchanged, so without this every such request is a 500: nothing
 * can be found under such an ID, and nothing that contains one is accepted.
 */
export function refuseNul<A extends Pick<Adapter, 'find' | 'upsert'>>(adapter: A): A {
	return {
		...adapter,
		find: (id: string) => (hasNul(id) ? Promise.resolve(undefined) : adapter.find(id)),
		upsert: (id: string, payload: Parameters<A['upsert']>[1], expiresIn: number) =>
			hasNul(payload)
				? Promise.reject(new errors.InvalidRequest('NUL characters are not allowed'))
				: adapter.upsert(id, payload, expiresIn),
	};
}

export function refuseLostConsumeRace(
	adapter: OidcAdapter,
	onRace: (model: string) => void,
): OidcAdapter {
	return {
		...adapter,
		async consume(id) {
			try {
				await adapter.consume(id);
			} catch (error) {
				if (!(error instanceof AlreadyConsumedError)) throw error;
				onRace(error.model);
				// A pushed authorization request is not a grant: upstream answers its reuse this way.
				if (error.model === 'PushedAuthorizationRequest') {
					throw new errors.InvalidRequestUri('request_uri already used');
				}
				throw new errors.InvalidGrant('grant already used');
			}
		},
	};
}
