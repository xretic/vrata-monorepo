// SPDX-License-Identifier: Apache-2.0
'use client';

import { useState } from 'react';
import { httpAccountApi } from '../../shared/api/account-api';
import { useLinkToken } from '../../shared/lib/use-link-token';
import { VerifyEmailPage } from './verify-email-page';

export function LiveVerifyEmailPage({ realm }: { readonly realm: string }) {
  const [account] = useState(() => httpAccountApi(realm));
  return <VerifyEmailPage token={useLinkToken()} account={account} />;
}
