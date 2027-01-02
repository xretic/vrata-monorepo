// SPDX-License-Identifier: Apache-2.0
'use client';

import { Card } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import type { Invitation, Member } from '../../entities/member';
import {
	InviteForm,
	LeaveOrganization,
	MemberList,
	OpenInvitations,
} from '../../features/manage-members';
import type { OpenRealm } from '../../shared/lib/administrator';
import { Page } from '../../shared/ui/page';
import { Trail } from '../../shared/ui/trail';

export interface MembersPageProps {
	readonly realm: OpenRealm;
	readonly ownId: string;
	readonly members: readonly Member[];
	/** Only owners see them. */
	readonly invitations: readonly Invitation[];
}

export function MembersPage({ realm, ownId, members, invitations }: MembersPageProps) {
	const t = useTranslations('members');
	const { slug, canManageMembers: canManage } = realm;
	return (
		<Page>
			<Trail realm={slug} section="members" />
			<h1>{t('title')}</h1>
			<p className="mt-1 max-w-[65ch] text-muted-foreground">{t('text')}</p>
			<div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
				<div className="flex min-w-0 flex-col gap-5">
					<Card flush title={t('people')}>
						<MemberList
							realm={slug}
							members={members}
							ownId={ownId}
							canManage={canManage}
						/>
					</Card>
					{invitations.length > 0 && (
						<Card flush title={t('open')}>
							<OpenInvitations realm={slug} invitations={invitations} />
						</Card>
					)}
					{realm.role !== null && (
						<div>
							<LeaveOrganization realm={slug} name={realm.displayName} />
						</div>
					)}
				</div>
				{canManage && (
					<Card title={t('inviteTitle')}>
						<InviteForm realm={slug} />
					</Card>
				)}
			</div>
		</Page>
	);
}
