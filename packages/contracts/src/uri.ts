// SPDX-License-Identifier: Apache-2.0
// Addresses of sites that an administrator registers. In a file of its own: the login app loads the
// links (links.ts) in the browser and must not load the management API with them.

import { z } from 'zod';

/** Printable ASCII: a URI percent-encodes everything else (RFC 3986). */
const URI_CHARACTERS = /^[\x21-\x7e]*$/;

/**
 * The URL parser also takes `https:host/cb` and `https:///host/cb`. A browser that gets such a
 * string in a redirect from another https page resolves it against that page, not to `host`.
 */
const HTTPS_AUTHORITY = /^https:\/\/[^/]/i;

/**
 * SEC-PROT-03: redirect URIs are compared as exact strings by oidc-provider. Here they must be
 * absolute `https:` URLs without fragment, credentials or wildcard. Loopback `http:` and native
 * custom schemes need a realm "development" flag (not in Phase 1), so they are refused.
 */
export const redirectUri = z
	.string()
	.max(2048)
	.refine(
		(value) => {
			if (value.includes('*')) return false;
			// The URL parser drops tabs, newlines and outer spaces and reads a backslash as `/`, but the
			// stored string is what a client's redirect_uri is compared with.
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
