// SPDX-License-Identifier: Apache-2.0
'use client';

import { parseLogoutFragment } from '@vrata/contracts/links';
import { useState } from 'react';
import { httpLogoutApi } from '../../shared/api/logout-api';
import { leaveTo } from '../../shared/lib/navigate';
import { useFragment } from '../../shared/lib/use-fragment';
import { LogoutPage } from './logout-page';

export function LiveLogoutPage({ realm }: { readonly realm: string }) {
	const [api] = useState(() => httpLogoutApi(realm));
	return <LogoutPage request={useFragment(parseLogoutFragment)} api={api} leave={leaveTo} />;
}
