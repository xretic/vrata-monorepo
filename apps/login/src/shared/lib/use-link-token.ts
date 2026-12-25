// SPDX-License-Identifier: Apache-2.0
'use client';

import { useFragment } from './use-fragment';

/** The one-time token of an e-mail link: `#token=…` (packages/contracts/src/links.ts). */
export function parseLinkToken(hash: string): string | undefined {
	const token = new URLSearchParams(hash.replace(/^#/, '')).get('token');
	return token !== null && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined;
}

/** `undefined` while the server renders, `null` if the link has no valid token. */
export function useLinkToken(): string | null | undefined {
	return useFragment(parseLinkToken);
}
