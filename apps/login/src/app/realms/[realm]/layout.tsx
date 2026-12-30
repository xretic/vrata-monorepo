// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { headers } from 'next/headers';
import { brandCss } from '../../../server/brand-css';
import { readLook } from '../../../server/idp';
import { BrandProvider } from '../../../shared/ui/brand';

/** Name, logo and colour of the organization on all of its pages (F1.2). */
export default async function Layout({ params, children }: LayoutProps<'/realms/[realm]'>) {
	const realm = realmSlug.safeParse((await params).realm);
	const look = realm.success ? await readLook(realm.data) : undefined;
	const css = brandCss(look?.primaryColor);
	const nonce = (await headers()).get('x-nonce') ?? undefined;
	return (
		<BrandProvider
			brand={look === undefined ? undefined : { name: look.displayName, logo: look.logo }}
		>
			{css !== undefined && <style nonce={nonce}>{css}</style>}
			{children}
		</BrandProvider>
	);
}
