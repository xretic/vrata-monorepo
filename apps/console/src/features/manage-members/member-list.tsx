// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { Avatar, Button, ConfirmDialog, RemoveUserIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type { Member } from '../../entities/member';
import type { Role } from '../../entities/role';
import { memberChangedResponse } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { pictureHref } from '../../shared/lib/links';
import { MemberFailure } from './member-failure';

export interface MemberListProps {
	readonly realm: string;
	readonly members: readonly Member[];
	readonly roles: readonly Role[];
	/** The roles of one of them, with a way to change them if that is allowed. */
	readonly renderRoles: (member: Member, canChange: boolean) => ReactNode;
	/** The person who is signed in; they leave instead of removing themselves. */
	readonly ownId: string;
	readonly canManage: boolean;
}

export function MemberList({
	realm,
	members,
	roles,
	renderRoles,
	ownId,
	canManage,
}: MemberListProps) {
	return (
		<ul className="divide-y divide-border">
			{members.map((member) => (
				<MemberRow
					key={member.userId}
					realm={realm}
					member={member}
					roles={roles}
					renderRoles={renderRoles}
					isSelf={member.userId === ownId}
					canManage={canManage}
				/>
			))}
		</ul>
	);
}

interface MemberRowProps {
	readonly realm: string;
	readonly member: Member;
	readonly roles: readonly Role[];
	readonly renderRoles: MemberListProps['renderRoles'];
	readonly isSelf: boolean;
	readonly canManage: boolean;
}

function MemberRow({ realm, member, roles, renderRoles, isSelf, canManage }: MemberRowProps) {
	const t = useTranslations('members');
	const cancel = useTranslations('common')('cancel');
	const router = useRouter();
	const [asking, setAsking] = useState(false);
	const path = bffPath(realm, 'members', member.userId);
	const onSuccess = () => {
		router.refresh();
	};
	const remove = useMutation({
		mutationFn: () => callBff(path, memberChangedResponse, { method: 'DELETE', body: {} }),
		onSuccess,
	});
	const { email } = member;
	// SEC-ORG-04: only people below; admin-api checks it again.
	const isBelow = member.roles.every(
		({ id }) => roles.find((role) => role.id === id)?.below === true,
	);
	return (
		<li className="px-5 py-4 sm:px-6">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
				<Avatar
					name={member.displayName ?? email}
					src={pictureHref(member.avatar)}
					tone={isSelf ? 'primary' : 'neutral'}
				/>
				<div className="min-w-0 flex-1 basis-48">
					<p className="font-medium wrap-anywhere">
						{member.displayName ?? email}
						{isSelf && (
							<span className="ms-2 font-normal text-muted-foreground">
								{t('you')}
							</span>
						)}
					</p>
					{member.displayName !== null && (
						<p className="text-sm wrap-anywhere text-muted-foreground">{email}</p>
					)}
				</div>
				{renderRoles(member, canManage && (isSelf || isBelow))}
				{canManage && !isSelf && isBelow && (
					<Button
						variant="outline"
						disabled={remove.isPending || remove.isSuccess}
						aria-label={t('removeOne', { email })}
						onClick={() => {
							setAsking(true);
						}}
					>
						<RemoveUserIcon className="size-[18px]" />
						{t('remove')}
					</Button>
				)}
			</div>
			<MemberFailure error={remove.error} />
			<ConfirmDialog
				open={asking}
				onOpenChange={setAsking}
				title={t('askTitle', { email })}
				description={t('askText')}
				confirmLabel={t('remove')}
				cancelLabel={cancel}
				onConfirm={() => {
					remove.mutate();
				}}
			/>
		</li>
	);
}
