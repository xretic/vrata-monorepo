// SPDX-License-Identifier: Apache-2.0
'use client';

import { useState } from 'react';
import { httpAccountApi } from '../../shared/api/account-api';
import { MIN_PASSWORD_LENGTH } from '../../shared/lib/password-length';
import { useLinkToken } from '../../shared/lib/use-link-token';
import { ResetPasswordPage } from './reset-password-page';

export function LiveResetPasswordPage({
	realm,
	consoleUrl,
}: {
	readonly realm: string;
	readonly consoleUrl: string;
}) {
	const [account] = useState(() => httpAccountApi(realm));
	return (
		<ResetPasswordPage
			consoleUrl={consoleUrl}
			token={useLinkToken()}
			account={account}
			minPasswordLength={MIN_PASSWORD_LENGTH}
		/>
	);
}
