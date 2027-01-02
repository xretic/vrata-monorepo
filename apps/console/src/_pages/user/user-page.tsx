// SPDX-License-Identifier: Apache-2.0
'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Avatar, Card } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { AuditTable, type AuditEvent } from '../../entities/audit-event';
import { isConsoleClient } from '../../entities/client';
import { RoleBadges, type Role } from '../../entities/role';
import { UserFacts, type UserDetails } from '../../entities/user';
import { AssignRoles } from '../../features/assign-roles';
import { AvatarField } from '../../features/change-avatar';
import { UserAccess } from '../../features/change-user-access';
import { UserCredentials, UserProfile } from '../../features/edit-user';
import { bffPath } from '../../shared/api/call-bff';
import { may, type OpenRealm } from '../../shared/lib/administrator';
import { pictureHref } from '../../shared/lib/links';
import { Trail } from '../../shared/ui/trail';

export interface UserPageProps {
	readonly realm: OpenRealm;
	readonly user: UserDetails;
	/** Absent for who may not see the audit log. */
	readonly events: readonly AuditEvent[] | undefined;
	/** Of the organization, for who may give them. */
	readonly roles: readonly Role[];
}

export function UserPage({ realm, user, events, roles }: UserPageProps) {
	const t = useTranslations('user');
	const common = useTranslations('common');
	const roleText = useTranslations('roleEditor');
	const queryClient = useQueryClient();
	const { slug } = realm;
	const name = user.displayName ?? user.email;
	const isPersonOfConsole = isConsoleClient(slug);
	// SEC-ORG-04: a user can have a role that stands as high as one's own. admin-api checks it again.
	const isBelow = user.roles.every(
		({ id }) => roles.find((role) => role.id === id)?.below === true,
	);
	const canManage = may(realm, 'manage_users');
	const canWrite = canManage && isBelow;
	// SEC-AUTH-11: nobody gets into the account of an administrator through this page.
	const canEnter = canWrite && may(realm, 'manage_credentials') && !isPersonOfConsole;
	const picture = <Avatar name={name} src={pictureHref(user.avatar)} size="lg" />;
	return (
		<>
			<Trail realm={slug} section="users" page={name} />
			<div className="flex items-center gap-4">
				{picture}
				<div className="min-w-0">
					<h1>{user.displayName ?? common('noName')}</h1>
					<p className="mt-1 wrap-anywhere text-muted-foreground">
						{t(user.emailVerified ? 'verified' : 'unverified', { email: user.email })}
					</p>
				</div>
			</div>
			{!canWrite && <p className="mt-3">{canManage ? t('tooHigh') : common('readOnly')}</p>}
			<div className="mt-6 flex max-w-4xl flex-col gap-5">
				<UserAccess key={user.id} realm={slug} user={user} readOnly={!canWrite} />
				{canWrite && (
					<Card title={t('profile')}>
						<div className="flex flex-col gap-6">
							<AvatarField
								path={bffPath(slug, 'users', user.id, 'avatar')}
								hasPicture={user.avatar !== null}
								onChanged={() => {
									// The list beside the page shows it too.
									void queryClient.invalidateQueries({
										queryKey: ['users', slug],
									});
								}}
							>
								{picture}
							</AvatarField>
							<UserProfile
								key={`${user.id} ${user.displayName ?? ''} ${user.email} ${String(user.emailVerified)}`}
								realm={slug}
								user={user}
								canChangeEmail={canEnter}
							/>
						</div>
					</Card>
				)}
				{!isPersonOfConsole && (
					<Card title={roleText('title')} text={t('rolesText')}>
						{canWrite ? (
							<AssignRoles
								key={user.id}
								path={bffPath(slug, 'users', user.id, 'roles')}
								email={user.email}
								roles={roles}
								held={user.roles}
								canChange
							/>
						) : (
							<RoleBadges roles={user.roles} />
						)}
					</Card>
				)}
				{canEnter && (
					<Card title={t('credentials')}>
						<UserCredentials key={user.id} realm={slug} user={user} />
					</Card>
				)}
				<Card title={t('details')}>
					<UserFacts user={user} />
				</Card>
				{events !== undefined && (
					<Card flush title={t('events')}>
						<AuditTable events={events} />
					</Card>
				)}
			</div>
		</>
	);
}
