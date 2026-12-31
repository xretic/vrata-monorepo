// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { notFound } from 'next/navigation';
import { getConfig } from '../../../../../server/config';
import { LiveVerifyEmailPage } from '../../../../../_pages/verify-email';

export default async function Page({ params }: PageProps<'/realms/[realm]/account/verify-email'>) {
	const realm = realmSlug.safeParse((await params).realm);
	if (!realm.success) notFound();
	return <LiveVerifyEmailPage realm={realm.data} consoleUrl={getConfig().publicConsoleUrl} />;
}
