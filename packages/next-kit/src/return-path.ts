// SPDX-License-Identifier: Apache-2.0

// Any origin works: the result must still have it after the browser's own URL parsing.
const BASE = 'https://return-path.invalid';

/**
 * SEC-WEB-06: accepts only a path of our own origin under one of `prefixes` (each ends with `/`), or one of `pages`.
 * It is parsed the way a browser does, so `//host`, `/\host`, `/../` and control characters
 * cannot slip through, and the normalised form is returned.
 */
export function safeReturnPath(
	value: unknown,
	prefixes: readonly `/${string}/`[],
	pages: readonly `/${string}`[] = [],
): string | undefined {
	if (typeof value !== 'string' || !value.startsWith('/') || value.length > 2_048)
		return undefined;
	if (!URL.canParse(value, BASE)) return undefined;
	const url = new URL(value, BASE);
	if (url.origin !== BASE || url.pathname.includes('//')) return undefined;
	const isAllowed =
		pages.some((page) => url.pathname === page) ||
		prefixes.some((prefix) => url.pathname.startsWith(prefix));
	if (!isAllowed) return undefined;
	return `${url.pathname}${url.search}`;
}
