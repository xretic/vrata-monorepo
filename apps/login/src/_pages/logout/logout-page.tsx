// SPDX-License-Identifier: Apache-2.0
'use client';

import type { LogoutPageParameters } from '@vrata/contracts/links';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { SignOutForm } from '../../features/sign-out';
import type { LogoutApi } from '../../shared/api/logout-api';
import { useAction } from '../../shared/lib/use-action';
import { GateLayout } from '../../shared/ui/gate-layout';
import { Screen } from '../../shared/ui/screen';

export interface LogoutPageProps {
	/** `null`: not opened by the idp. `undefined`: not known yet (server rendering). */
	readonly request: LogoutPageParameters | null | undefined;
	readonly api: LogoutApi;
	readonly leave: (redirectTo: string) => void;
}

export function LogoutPage({ request, api, leave }: LogoutPageProps) {
	const [out, setOut] = useState(false);
	if (request === undefined) return <GateLayout>{null}</GateLayout>;
	return (
		<GateLayout open={request === null || out ? 'shut' : 'enter'}>
			{request === null ? (
				<Expired />
			) : (
				<SignOut
					request={request}
					api={api}
					leave={leave}
					onOut={() => {
						setOut(true);
					}}
				/>
			)}
		</GateLayout>
	);
}

function Expired({ announce = false }: { readonly announce?: boolean }) {
	const t = useTranslations('signOut');
	return <Screen announce={announce} title={t('expiredTitle')} text={t('expiredText')} />;
}

interface SignOutProps extends Omit<LogoutPageProps, 'request'> {
	readonly request: LogoutPageParameters;
	/** The gate closes behind whoever leaves. */
	readonly onOut: () => void;
}

function SignOut({ request, api, leave, onOut }: SignOutProps) {
	const t = useTranslations('signOut');
	const action = useAction();
	const [leaving, setLeaving] = useState(false);
	const startedRef = useRef(false);
	const { xsrf, confirm } = request;
	const finish = (signOut: boolean) =>
		void action.run(
			() => api.finish(xsrf, signOut),
			({ redirectTo }) => {
				setLeaving(true);
				if (signOut) onOut();
				leave(redirectTo);
			},
		);

	useEffect(() => {
		// Nobody is signed in, or somebody else is signing in: there is nothing to ask. The secret works
		// once, and React runs effects twice in development.
		if (confirm || startedRef.current) return;
		startedRef.current = true;
		finish(true);
	});

	if (action.failure?.error === 'interaction_expired') return <Expired announce />;
	// If it did not work by itself, the buttons are the way to try again.
	if (leaving || (!confirm && action.failure === undefined)) {
		return <Screen title={t('busy')} />;
	}
	return (
		<Screen title={t('title')} text={t('text')}>
			<SignOutForm busy={action.busy} failure={action.failure} onAnswer={finish} />
		</Screen>
	);
}
