// SPDX-License-Identifier: Apache-2.0
'use client';

import { useState } from 'react';
import { httpAccountApi } from '../../shared/api/account-api';
import { useLinkToken } from '../../shared/lib/use-link-token';
import { VerifyEmailPage } from './verify-email-page';

export function LiveVerifyEmailPage({
	realm,
	consoleUrl,
}: {
	readonly realm: string;
	readonly consoleUrl: string;
}) {
	const [account] = useState(() => httpAccountApi(realm));
	return <VerifyEmailPage consoleUrl={consoleUrl} token={useLinkToken()} account={account} />;
}
