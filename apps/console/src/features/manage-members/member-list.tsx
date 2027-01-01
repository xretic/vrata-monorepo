// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import type { MemberRole } from '@vrata/contracts/admin';
import { Avatar, Button, ConfirmDialog, RemoveUserIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { RoleName, RoleSelect, type Member } from '../../entities/member';
import { memberChangedResponse } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { MemberFailure } from './member-failure';

export interface MemberListProps {
	readonly realm: string;
	readonly members: readonly Member[];
	/** The person who is signed in; they leave instead of removing themselves. */
	readonly ownId: string;
	readonly canManage: boolean;
}

export function MemberList({ realm, members, ownId, canManage }: MemberListProps) {
	return (
		<ul className="divide-y divide-border border-y border-border">
			{members.map((member) => (
				<MemberRow
					key={member.userId}
					realm={realm}
					member={member}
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
	readonly isSelf: boolean;
	readonly canManage: boolean;
}

function MemberRow({ realm, member, isSelf, canManage }: MemberRowProps) {
	const t = useTranslations('members');
	const cancel = useTranslations('common')('cancel');
	const router = useRouter();
	const [asking, setAsking] = useState(false);
	const path = bffPath(realm, 'members', member.userId);
	const onSuccess = () => {
		router.refresh();
	};
	const changeRole = useMutation({
		mutationFn: (role: MemberRole) =>
			callBff(path, memberChangedResponse, { method: 'PUT', body: { role } }),
		onSuccess,
	});
	const remove = useMutation({
		mutationFn: () => callBff(path, memberChangedResponse, { method: 'DELETE', body: {} }),
		onSuccess,
	});
	const { email } = member;
	return (
		<li className="py-4">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
				<Avatar name={member.displayName ?? email} tone={isSelf ? 'primary' : 'neutral'} />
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
				{canManage ? (
					<RoleSelect
						label={t('roleOf', { email })}
						value={changeRole.isPending ? changeRole.variables : member.role}
						disabled={changeRole.isPending}
						onChange={(role) => {
							changeRole.mutate(role);
						}}
					/>
				) : (
					<RoleName role={member.role} />
				)}
				{canManage && !isSelf && (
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
			<MemberFailure error={changeRole.error ?? remove.error} />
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
