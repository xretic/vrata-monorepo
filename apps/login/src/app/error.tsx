// SPDX-License-Identifier: Apache-2.0
'use client';

import { FailedPage } from '../_pages/message';

/**
 * Next.js hides the message of the error from the browser and gives it a `digest`; the server's log has
 * the same one beside the cause (F1.8).
 */
export default function ErrorPage({ error }: { readonly error: Error & { digest?: string } }) {
	return <FailedPage reference={error.digest} />;
}
