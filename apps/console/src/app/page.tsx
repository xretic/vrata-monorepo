// SPDX-License-Identifier: Apache-2.0
import { redirect } from 'next/navigation';
import { isConsoleClient } from '../entities/client';
import { listOpenRealms, openPage } from '../server/admin-api';
import { ORGANIZATIONS_HREF, sectionHref } from '../shared/lib/links';

/** Straight to work when there is nothing to choose between. */
export default async function Page() {
	const { api } = await openPage();
	const [{ items: realms }, { items: invitations }] = await Promise.all([
		listOpenRealms(),
		api.listReceivedInvitations(),
	]);
	const [only, ...others] = realms.filter(({ slug }) => !isConsoleClient(slug));
	if (only === undefined || others.length > 0 || invitations.length > 0)
		redirect(ORGANIZATIONS_HREF);
	redirect(sectionHref(only.slug, 'applications'));
}
