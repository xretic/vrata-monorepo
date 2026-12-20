// SPDX-License-Identifier: Apache-2.0
'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

const noSubscription = () => () => undefined;

/** The one-time token of an e-mail link: `#token=…` (packages/contracts/src/links.ts). */
export function parseLinkToken(hash: string): string | undefined {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  return token !== null && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined;
}

/**
 * Reads the token from the fragment and takes it out of the address bar, so it is not left in
 * the history or on a shared screen (SEC-AUTH-06). `undefined` while the server renders,
 * `null` if the link has no valid token.
 */
export function useLinkToken(): string | null | undefined {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const [token] = useState(() =>
    typeof window === 'undefined' ? undefined : (parseLinkToken(window.location.hash) ?? null),
  );
  useEffect(() => {
    if (window.location.hash !== '') {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);
  return inBrowser ? token : undefined;
}
