// SPDX-License-Identifier: Apache-2.0
// Addresses of sites that an administrator registers. In a file of its own: the login app loads the
// links (links.ts) in the browser and must not load the management API with them.

import { z } from 'zod';

/** Printable ASCII: a URI percent-encodes everything else (RFC 3986). */
const URI_CHARACTERS = /^[\x21-\x7e]*$/;

/**
 * The URL parser also takes `https:host/cb` and `https:///host/cb`. A browser that finds such a
 * string in a link on another https page resolves it against that page, not to `host`. The table has the same
 * rule (oidc_clients_verify_email_uri_https): lower case, and no `@`, not even an empty one, in the authority.
 */
const HTTPS_AUTHORITY = /^https:\/\/[^/?#@]+([/?]|$)/;

/**
 * SEC-API-06: a page of a site that gets one-time tokens. An absolute `https:` URL without fragment,
 * credentials or wildcard, used exactly as it is stored.
 */
export const pageUri = z
	.string()
	.max(2048)
	.refine(
		(value) => {
			if (value.includes('*')) return false;
			// The URL parser drops tabs, newlines and outer spaces and reads a backslash as `/`, but the
			// stored string is what a link in a mail begins with.
			if (value.includes('\\') || !URI_CHARACTERS.test(value)) return false;
			if (!HTTPS_AUTHORITY.test(value)) return false;
			let url: URL;
			try {
				url = new URL(value);
			} catch {
				return false;
			}
			return (
				url.hash === '' &&
				!value.includes('#') &&
				url.username === '' &&
				url.password === '' &&
				url.hostname !== ''
			);
		},
		{ error: 'must be an absolute https URL without fragment, credentials or wildcard' },
	)
	.meta({ description: 'Absolute https URL without fragment, credentials or wildcard.' });
