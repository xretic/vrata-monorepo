// SPDX-License-Identifier: Apache-2.0
import { redirect } from 'next/navigation';
import { openPage } from '../server/admin-api';
import { homeRealm } from '../shared/lib/home-realm';
import { sectionHref } from '../shared/lib/links';

export default async function Page() {
	const { api } = await openPage();
	const { items } = await api.listRealms();
	redirect(sectionHref(homeRealm(items), 'applications'));
}
