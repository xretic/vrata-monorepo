// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { notFound } from 'next/navigation';
import { LiveLogoutPage } from '../../../../../_pages/logout';

export default async function Page({ params }: PageProps<'/realms/[realm]/account/logout'>) {
	const realm = realmSlug.safeParse((await params).realm);
	if (!realm.success) notFound();
	return <LiveLogoutPage realm={realm.data} />;
}
