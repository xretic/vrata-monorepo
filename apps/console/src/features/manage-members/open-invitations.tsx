// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { Button } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'use-intl';
import type { Invitation } from '../../entities/member';
import { memberChangedResponse } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

export interface OpenInvitationsProps {
	readonly realm: string;
	readonly invitations: readonly Invitation[];
}

export function OpenInvitations({ realm, invitations }: OpenInvitationsProps) {
	return (
		<ul className="divide-y divide-border">
			{invitations.map((invitation) => (
				<Row key={invitation.id} realm={realm} invitation={invitation} />
			))}
		</ul>
	);
}

function Row({ realm, invitation }: { readonly realm: string; readonly invitation: Invitation }) {
	const t = useTranslations('members');
	const noRole = useTranslations('roleEditor')('none');
	const format = useFormatter();
	const router = useRouter();
	const { id, email, role, expiresAt } = invitation;
	const withdraw = useMutation({
		mutationFn: () =>
			callBff(bffPath(realm, 'invitations', id), memberChangedResponse, {
				method: 'DELETE',
				body: {},
			}),
		onSuccess: () => {
			router.refresh();
		},
	});
	return (
		<li className="px-5 py-3.5 sm:px-6">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<div className="min-w-0 flex-1 basis-48">
					<p className="font-medium wrap-anywhere">{email}</p>
					<p className="text-sm text-muted-foreground">
						{t('waiting', {
							role: role?.name ?? noRole,
							date: format.dateTime(new Date(expiresAt), { dateStyle: 'medium' }),
						})}
					</p>
				</div>
				<Button
					variant="outline"
					disabled={withdraw.isPending || withdraw.isSuccess}
					aria-label={t('withdrawOne', { email })}
					onClick={() => {
						withdraw.mutate();
					}}
				>
					{t('withdraw')}
				</Button>
			</div>
			<Failure error={withdraw.error} />
		</li>
	);
}
