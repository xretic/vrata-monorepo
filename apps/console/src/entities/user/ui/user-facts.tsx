// SPDX-License-Identifier: Apache-2.0
'use client';

import type { userDetailsResponse } from '@vrata/contracts/admin';
import { useFormatter, useTranslations } from 'use-intl';
import type { z } from 'zod';
import { Facts } from '../../../shared/ui/facts';

export type UserDetails = z.infer<typeof userDetailsResponse>;

export interface UserFactsProps {
	readonly user: UserDetails;
}

export function UserFacts({ user }: UserFactsProps) {
	const t = useTranslations('user');
	const common = useTranslations('common');
	const format = useFormatter();
	const date = (value: string) =>
		`${format.dateTime(new Date(value), { dateStyle: 'long', timeStyle: 'short' })} UTC`;
	return (
		<Facts
			facts={[
				[
					t('lastLogin'),
					user.lastLoginAt === null ? common('never') : date(user.lastLoginAt),
				],
				[t('secondFactor'), user.mfa ? t('mfaOn') : t('mfaOff')],
				[t('password'), user.hasPassword ? t('passwordOn') : t('passwordOff')],
				[t('created'), date(user.createdAt)],
				[
					t('id'),
					<span key="id" className="font-mono text-sm wrap-anywhere">
						{user.id}
					</span>,
				],
			]}
		/>
	);
}
