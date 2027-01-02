// SPDX-License-Identifier: Apache-2.0

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/**
 * Keeps a display preference in a cookie the server reads. Only for values from a fixed list
 * (language, theme): the cookie is readable by scripts.
 */
export function rememberPreference(cookie: `__Host-vrata-${string}`, value: string): void {
	document.cookie = `${cookie}=${encodeURIComponent(value)}; Path=/; Max-Age=${String(ONE_YEAR_SECONDS)}; SameSite=Lax; Secure`;
}

/** The same, then reloads, so the server renders the page again with it. */
export function savePreference(cookie: `__Host-vrata-${string}`, value: string): void {
	rememberPreference(cookie, value);
	window.location.reload();
}
