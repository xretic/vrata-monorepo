// SPDX-License-Identifier: Apache-2.0
import { pageUri } from '@vrata/contracts/admin';

/** The two pages of a site that the links in e-mails open. */
export const PAGE_FIELDS = ['verifyEmailUri', 'resetPasswordUri'] as const;

export type PageProblem =
	'missing' | 'wildcard' | 'notUrl' | 'scheme' | 'fragment' | 'credentials' | 'tooLong';

/**
 * Says what is wrong with an address, in the order a person would fix it. The contract decides
 * (SEC-API-06): whatever it refuses is a problem here too, even without a precise reason.
 */
export function pageProblem(value: string): PageProblem | undefined {
	if (pageUri.safeParse(value).success) return undefined;
	if (value.trim() === '') return 'missing';
	if (value.length > 2048) return 'tooLong';
	if (value.includes('*')) return 'wildcard';
	if (!URL.canParse(value)) return 'notUrl';
	const url = new URL(value);
	if (url.protocol !== 'https:') return 'scheme';
	if (value.includes('#')) return 'fragment';
	if (url.username !== '' || url.password !== '') return 'credentials';
	return 'notUrl';
}
