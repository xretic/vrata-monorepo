// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { Button, ConfirmDialog, SignOutIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { memberChangedResponse } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { ORGANIZATIONS_HREF } from '../../shared/lib/links';
import { MemberFailure } from './member-failure';

export interface LeaveOrganizationProps {
	readonly realm: string;
	readonly name: string;
}

export function LeaveOrganization({ realm, name }: LeaveOrganizationProps) {
	const t = useTranslations('members');
	const cancel = useTranslations('common')('cancel');
	const router = useRouter();
	const [asking, setAsking] = useState(false);
	const leave = useMutation({
		mutationFn: () =>
			callBff(bffPath(realm, 'leave'), memberChangedResponse, { method: 'POST', body: {} }),
		onSuccess: () => {
			router.push(ORGANIZATIONS_HREF);
			router.refresh();
		},
	});
	return (
		<>
			<Button
				variant="outline"
				disabled={leave.isPending || leave.isSuccess}
				onClick={() => {
					setAsking(true);
				}}
			>
				<SignOutIcon className="size-[18px]" />
				{t('leave')}
			</Button>
			<MemberFailure error={leave.error} />
			<ConfirmDialog
				open={asking}
				onOpenChange={setAsking}
				title={t('leaveTitle', { name })}
				description={t('leaveText')}
				confirmLabel={t('leave')}
				cancelLabel={cancel}
				onConfirm={() => {
					leave.mutate();
				}}
			/>
		</>
	);
}
