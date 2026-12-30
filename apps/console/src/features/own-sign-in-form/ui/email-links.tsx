// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { clientEmailLinksRequest, type ClientResponse } from '@vrata/contracts/admin';
import { Button, Field, Input } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { redirectUriProblem } from '../../../entities/client';
import { clientResponse } from '../../../shared/api/answers';
import { bffPath, callBff } from '../../../shared/api/call-bff';
import { Failure } from '../../../shared/ui/failure';

export interface EmailLinksProps {
	readonly realm: string;
	readonly client: ClientResponse;
	readonly readOnly: boolean;
}

const pagesOf = ({ verifyEmailUri, resetPasswordUri }: ClientResponse) => ({
	verifyEmailUri: verifyEmailUri ?? '',
	resetPasswordUri: resetPasswordUri ?? '',
});
const FIELDS = ['verifyEmailUri', 'resetPasswordUri'] as const;

/** SEC-API-06: whoever owns such a page gets one-time tokens, so the text says so. */
export function EmailLinks({ realm, client, readOnly }: EmailLinksProps) {
	const t = useTranslations('ownForm');
	const problem = useTranslations('uriProblem');
	const router = useRouter();
	const [saved, setSaved] = useState(() => pagesOf(client));
	const [pages, setPages] = useState(saved);
	const save = useMutation({
		mutationFn: () =>
			callBff(bffPath(realm, 'clients', client.clientId, 'email-links'), clientResponse, {
				method: 'PUT',
				body: clientEmailLinksRequest.parse({
					verifyEmailUri: pages.verifyEmailUri === '' ? null : pages.verifyEmailUri,
					resetPasswordUri: pages.resetPasswordUri === '' ? null : pages.resetPasswordUri,
				}),
			}),
		onSuccess: (stored) => {
			setSaved(pagesOf(stored));
			setPages(pagesOf(stored));
			router.refresh();
		},
	});
	const problemOf = (value: string) => (value === '' ? undefined : redirectUriProblem(value));
	const dirty = FIELDS.some((field) => pages[field] !== saved[field]);
	const valid = FIELDS.every((field) => problemOf(pages[field]) === undefined);
	return (
		<form
			className="mt-7 flex max-w-[60ch] flex-col gap-4"
			onSubmit={(event) => {
				event.preventDefault();
				if (dirty && valid && !save.isPending) save.mutate();
			}}
		>
			<div>
				<h3 className="font-medium">{t('linksTitle')}</h3>
				<p className="mt-1 text-muted-foreground">{t('linksText')}</p>
			</div>
			{FIELDS.map((field) => {
				const reason = problemOf(pages[field]);
				return (
					<Field
						key={field}
						label={t(field)}
						error={reason === undefined ? undefined : problem(reason)}
					>
						{(control) => (
							<Input
								{...control}
								mono
								type="text"
								inputMode="url"
								autoComplete="off"
								value={pages[field]}
								readOnly={readOnly}
								onChange={(event) => {
									save.reset();
									setPages({ ...pages, [field]: event.target.value });
								}}
							/>
						)}
					</Field>
				);
			})}
			{!readOnly && (
				<Button
					type="submit"
					className="self-start"
					disabled={!dirty || !valid || save.isPending}
				>
					{t('saveLinks')}
				</Button>
			)}
			<p role="status" className="font-medium text-primary">
				{save.isSuccess ? t('linksSaved') : ''}
			</p>
			<Failure error={save.error} />
		</form>
	);
}
