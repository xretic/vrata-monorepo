// SPDX-License-Identifier: Apache-2.0
import { notFound } from 'next/navigation';

/** Only the administrators have pages here (SEC-API-02); the idp answers nobody else either. */
export default async function Layout({ params, children }: LayoutProps<'/realms/[realm]'>) {
	if ((await params).realm !== 'system') notFound();
	return children;
}
