// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { ownProfileRequest } from '@vrata/contracts/admin';
import { Button, Field, Input, ProfileIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

const done = z.object({ result: z.literal('done') });

/** What the person who is signed in is called. */
export function OwnNameForm({ name }: { readonly name: string | null }) {
	const t = useTranslations('user');
	const common = useTranslations('common');
	const router = useRouter();
	const [value, setValue] = useState(name ?? '');
	const input = ownProfileRequest.safeParse({ displayName: value.trim() === '' ? null : value });
	const save = useMutation({
		mutationFn: (body: object) => callBff('/api/me', done, { method: 'PUT', body }),
		onSuccess: () => {
			router.refresh();
		},
	});
	return (
		<form
			noValidate
			method="post"
			className="flex flex-col gap-3"
			onSubmit={(event) => {
				event.preventDefault();
				if (input.success) save.mutate(input.data);
			}}
		>
			<Field label={t('name')}>
				{(control) => (
					<Input
						{...control}
						icon={ProfileIcon}
						value={value}
						maxLength={100}
						autoComplete="name"
						onChange={(event) => {
							save.reset();
							setValue(event.target.value);
						}}
					/>
				)}
			</Field>
			<Failure error={save.error} />
			<div className="flex flex-wrap items-center gap-3">
				<Button type="submit" disabled={save.isPending || !input.success}>
					{common('save')}
				</Button>
				<p role="status" className="font-medium text-primary">
					{save.isSuccess && common('saved')}
				</p>
			</div>
		</form>
	);
}
