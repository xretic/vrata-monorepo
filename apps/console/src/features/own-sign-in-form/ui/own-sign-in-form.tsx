// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import type { ClientResponse } from '@vrata/contracts/admin';
import { Button, ConfirmDialog } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';
import { clientResponse } from '../../../shared/api/answers';
import { bffPath, callBff } from '../../../shared/api/call-bff';
import { Failure } from '../../../shared/ui/failure';
import { EmailLinks } from './email-links';

export interface OwnSignInFormProps {
	readonly realm: string;
	readonly client: ClientResponse;
	readonly readOnly: boolean;
}

/** Whether the site's backend may call the headless sign-in API (ADR-0022), and its pages. */
export function OwnSignInForm({ realm, client, readOnly }: OwnSignInFormProps) {
	const t = useTranslations('ownForm');
	const cancel = useTranslations('common')('cancel');
	const id = useId();
	const router = useRouter();
	const [enabled, setEnabled] = useState(client.headless);
	const [asking, setAsking] = useState(false);
	const change = useMutation({
		mutationFn: (next: boolean) =>
			callBff(bffPath(realm, 'clients', client.clientId, 'headless'), clientResponse, {
				method: 'PUT',
				body: { enabled: next },
			}),
		onSuccess: (stored) => {
			setEnabled(stored.headless);
			router.refresh();
		},
	});
	return (
		<section aria-labelledby={id}>
			<h2 id={id}>{t('title')}</h2>
			<p className="mt-1 max-w-[60ch] text-muted-foreground">{t('text')}</p>
			<p role="status" className="mt-3 font-medium">
				{enabled ? t('on') : t('off')}
			</p>
			{!readOnly && (
				<Button
					variant="outline"
					className="mt-3"
					disabled={change.isPending}
					onClick={() => {
						setAsking(true);
					}}
				>
					{enabled ? t('turnOff') : t('turnOn')}
				</Button>
			)}
			<Failure error={change.error} />
			{enabled && <EmailLinks realm={realm} client={client} readOnly={readOnly} />}
			<ConfirmDialog
				open={asking}
				onOpenChange={setAsking}
				title={t(enabled ? 'askOffTitle' : 'askOnTitle', { app: client.name })}
				description={t(enabled ? 'askOffText' : 'askOnText')}
				confirmLabel={enabled ? t('turnOff') : t('turnOn')}
				cancelLabel={cancel}
				onConfirm={() => {
					change.mutate(!enabled);
				}}
			/>
		</section>
	);
}
