// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { Button, SignOutIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

const signedOut = z.object({ redirectTo: z.string() });

export interface SignOutButtonProps {
	/** A row of a menu instead of a framed button. */
	readonly inMenu?: boolean | undefined;
}

/** Ends the session here, then goes to the idp's own sign-out. */
export function SignOutButton({ inMenu = false }: SignOutButtonProps) {
	const t = useTranslations('common');
	const signOut = useMutation({
		mutationFn: () => callBff('/auth/logout', signedOut, { method: 'POST', body: {} }),
		onSuccess: ({ redirectTo }) => {
			window.location.assign(redirectTo);
		},
	});
	return (
		<>
			<Button
				variant={inMenu ? 'link' : 'outline'}
				className={inMenu ? 'mx-0 w-full justify-start gap-3 px-3 font-normal' : 'w-fit'}
				disabled={signOut.isPending || signOut.isSuccess}
				onClick={() => {
					signOut.mutate();
				}}
			>
				<SignOutIcon className={inMenu ? 'size-5 text-muted-foreground' : 'size-[18px]'} />
				{t('signOut')}
			</Button>
			<Failure error={signOut.error} />
		</>
	);
}
