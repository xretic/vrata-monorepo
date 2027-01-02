// SPDX-License-Identifier: Apache-2.0

/** Our own pages about the law, `/legal/<name>`. */
export const LEGAL_DOCUMENTS = ['cookies', 'privacy', 'terms'] as const;
export type LegalDocument = (typeof LEGAL_DOCUMENTS)[number];

/** Where each document is. */
export type LegalLinks = Readonly<Record<LegalDocument, string>>;

export interface LegalSettings {
	readonly termsUrl: string | undefined;
	readonly privacyUrl: string | undefined;
}

/** Whoever runs an installation can have terms and a privacy policy of their own. */
export function legalLinks({ termsUrl, privacyUrl }: LegalSettings): LegalLinks {
	return {
		cookies: '/legal/cookies',
		privacy: privacyUrl ?? '/legal/privacy',
		terms: termsUrl ?? '/legal/terms',
	};
}

/** Set once the visitor has closed the notice about cookies. */
export const COOKIE_NOTICE_COOKIE = '__Host-vrata-cookie-notice';
