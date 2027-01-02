// SPDX-License-Identifier: Apache-2.0
'use client';

import { Avatar, Card } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { AuditTable, type AuditEvent } from '../../entities/audit-event';
import { UserFacts, type UserDetails } from '../../entities/user';
import { UserAccess } from '../../features/change-user-access';
import { Trail } from '../../shared/ui/trail';

export interface UserPageProps {
	readonly realm: string;
	readonly user: UserDetails;
	readonly events: readonly AuditEvent[];
	readonly canWrite: boolean;
}

export function UserPage({ realm, user, events, canWrite }: UserPageProps) {
	const t = useTranslations('user');
	const common = useTranslations('common');
	return (
		<>
			<Trail realm={realm} section="users" page={user.displayName ?? user.email} />
			<div className="flex items-center gap-4">
				<Avatar name={user.displayName ?? user.email} size="lg" />
				<div className="min-w-0">
					<h1>{user.displayName ?? common('noName')}</h1>
					<p className="mt-1 wrap-anywhere text-muted-foreground">
						{t(user.emailVerified ? 'verified' : 'unverified', { email: user.email })}
					</p>
				</div>
			</div>
			{!canWrite && <p className="mt-3">{common('readOnly')}</p>}
			<div className="mt-6 flex max-w-4xl flex-col gap-5">
				<UserAccess key={user.id} realm={realm} user={user} readOnly={!canWrite} />
				<Card title={t('details')}>
					<UserFacts user={user} />
				</Card>
				<Card flush title={t('events')}>
					<AuditTable events={events} />
				</Card>
			</div>
		</>
	);
}
