// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { Arch, Button, initialsOf } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'use-intl';
import type { ReceivedInvitation } from '../../entities/member';
import { invitationAnsweredResponse } from '../../shared/api/answers';
import { callBff } from '../../shared/api/call-bff';
import { sectionHref } from '../../shared/lib/links';
import { Failure } from '../../shared/ui/failure';

export function InvitationCard({ invitation }: { readonly invitation: ReceivedInvitation }) {
	const t = useTranslations('organizations');
	const roles = useTranslations('roles');
	const format = useFormatter();
	const router = useRouter();
	const { id, realm, role, invitedBy, expiresAt } = invitation;
	const answer = useMutation({
		mutationFn: (choice: 'accept' | 'decline') =>
			callBff(
				`/api/invitations/${encodeURIComponent(id)}/${choice}`,
				invitationAnsweredResponse,
				{ method: 'POST', body: {} },
			),
		onSuccess: (joined, choice) => {
			if (choice === 'accept') router.push(sectionHref(joined.realm, 'applications'));
			router.refresh();
		},
	});
	const busy = answer.isPending || answer.isSuccess;
	return (
		<li className="rounded-xl border border-border bg-background p-5 shadow-raised">
			<div className="flex gap-4">
				<Arch>{initialsOf(realm.displayName).slice(0, 1)}</Arch>
				<div className="min-w-0 flex-1">
					<p className="font-medium wrap-anywhere">{realm.displayName}</p>
					<p className="mt-1 wrap-anywhere text-muted-foreground">
						{invitedBy === null
							? t('invitedAs', { role: roles(`${role}.name`) })
							: t('invitedBy', { email: invitedBy, role: roles(`${role}.name`) })}
					</p>
					<p className="mt-1 text-sm text-muted-foreground">
						{t('validUntil', {
							date: format.dateTime(new Date(expiresAt), { dateStyle: 'long' }),
						})}
					</p>
					<div className="mt-4 flex flex-wrap gap-2">
						<Button
							disabled={busy}
							onClick={() => {
								answer.mutate('accept');
							}}
						>
							{t('accept')}
						</Button>
						<Button
							variant="outline"
							disabled={busy}
							onClick={() => {
								answer.mutate('decline');
							}}
						>
							{t('decline')}
						</Button>
					</div>
					<Failure error={answer.error} />
				</div>
			</div>
		</li>
	);
}
