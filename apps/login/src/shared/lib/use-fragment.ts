// SPDX-License-Identifier: Apache-2.0
'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

const noSubscription = () => () => undefined;

/**
 * Reads a secret from the fragment and takes it out of the address bar, so it is not left in the
 * history or on a shared screen (SEC-AUTH-06). `undefined` while the server renders, `null` if
 * `parse` finds nothing.
 */
export function useFragment<T>(parse: (hash: string) => T | undefined): T | null | undefined {
	const inBrowser = useSyncExternalStore(
		noSubscription,
		() => true,
		() => false,
	);
	const [value] = useState(() =>
		typeof window === 'undefined' ? undefined : (parse(window.location.hash) ?? null),
	);
	useEffect(() => {
		if (window.location.hash !== '') {
			window.history.replaceState(null, '', window.location.pathname);
		}
		// Another link to the same page, opened in this tab, changes the fragment only. Start over with it.
		const startOver = () => {
			if (window.location.hash !== '') window.location.reload();
		};
		window.addEventListener('hashchange', startOver);
		return () => {
			window.removeEventListener('hashchange', startOver);
		};
	}, []);
	return inBrowser ? value : undefined;
}
