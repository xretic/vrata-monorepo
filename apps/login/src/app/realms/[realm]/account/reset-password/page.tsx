// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { notFound } from 'next/navigation';
import { getConfig } from '../../../../../server/config';
import { LiveResetPasswordPage } from '../../../../../_pages/reset-password';

export default async function Page({
	params,
}: PageProps<'/realms/[realm]/account/reset-password'>) {
	const realm = realmSlug.safeParse((await params).realm);
	if (!realm.success) notFound();
	return <LiveResetPasswordPage realm={realm.data} consoleUrl={getConfig().publicConsoleUrl} />;
}
