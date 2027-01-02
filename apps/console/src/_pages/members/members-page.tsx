// SPDX-License-Identifier: Apache-2.0
'use client';

import { Card } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import type { Invitation, Member } from '../../entities/member';
import type { Role } from '../../entities/role';
import { AssignRoles } from '../../features/assign-roles';
import {
	InviteForm,
	LeaveOrganization,
	MemberList,
	OpenInvitations,
} from '../../features/manage-members';
import { bffPath } from '../../shared/api/call-bff';
import { may, type OpenRealm } from '../../shared/lib/administrator';
import { Page } from '../../shared/ui/page';
import { Trail } from '../../shared/ui/trail';

export interface MembersPageProps {
	readonly realm: OpenRealm;
	readonly ownId: string;
	readonly members: readonly Member[];
	/** For who may give them. */
	readonly roles: readonly Role[];
	/** Only owners see them. */
	readonly invitations: readonly Invitation[];
}

export function MembersPage({ realm, ownId, members, roles, invitations }: MembersPageProps) {
	const t = useTranslations('members');
	const { slug } = realm;
	const canManage = may(realm, 'manage_members');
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
							roles={roles}
							renderRoles={(member, canChange) => (
								<AssignRoles
									path={bffPath(slug, 'members', member.userId)}
									email={member.email}
									roles={roles}
									held={member.roles}
									canChange={canChange}
									withOwner
								/>
							)}
							ownId={ownId}
							canManage={canManage}
						/>
					</Card>
					{invitations.length > 0 && (
						<Card flush title={t('open')}>
							<OpenInvitations realm={slug} invitations={invitations} />
						</Card>
					)}
					{realm.roles !== null && (
						<div>
							<LeaveOrganization realm={slug} name={realm.displayName} />
						</div>
					)}
				</div>
				{canManage && (
					<Card title={t('inviteTitle')}>
						<InviteForm realm={slug} roles={roles} />
					</Card>
				)}
			</div>
		</Page>
	);
}
