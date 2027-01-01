// SPDX-License-Identifier: Apache-2.0
'use client';

import type { MemberRole } from '@vrata/contracts/admin';
import { Badge } from '@vrata/ui';
import { useTranslations } from 'use-intl';

export function RoleName({ role }: { readonly role: MemberRole }) {
	const t = useTranslations('roles');
	return <Badge tone={role === 'owner' ? 'green' : 'neutral'}>{t(`${role}.name`)}</Badge>;
}
