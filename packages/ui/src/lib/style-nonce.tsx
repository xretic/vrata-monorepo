// SPDX-License-Identifier: Apache-2.0
'use client';

import { getNonce, setNonce } from 'get-nonce';

/**
 * Radix dialogs add one `<style>` element to lock scrolling. With the nonce of the page's CSP the
 * browser accepts it (SEC-WEB-01); without it, the page behind a dialog scrolls.
 *
 * Only the first nonce counts: the browser keeps the policy of the document it loaded, while
 * every later navigation inside the app renders this with the nonce of a newer response.
 */
export function StyleNonce({ nonce }: { readonly nonce: string | undefined }) {
  if (nonce !== undefined && typeof window !== 'undefined' && getNonce() === undefined) {
    setNonce(nonce);
  }
  return null;
}
