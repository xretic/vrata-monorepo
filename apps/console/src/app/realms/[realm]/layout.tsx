// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { z } from 'zod';
import { openRealm } from '../../../server/admin-api';
import { pathParams } from '../../../server/params';
import { Shell } from '../../shell';

const path = z.object({ realm: realmSlug });

export default async function Layout({ params, children }: LayoutProps<'/realms/[realm]'>) {
	const { realm } = await openRealm((await pathParams(path, params)).realm);
	return <Shell realm={realm}>{children}</Shell>;
}
