// SPDX-License-Identifier: Apache-2.0
import { buttonClasses, Card, EmptyState, ProfileIcon, SignInIcon } from '@vrata/ui';
import Link from 'next/link';
import { readSession } from '../server/session';
import { userInfo } from '../server/vrata';
import { ActionButton } from './action-button';

export default async function Page() {
	const session = await readSession();
	if (session === undefined || !('signedIn' in session)) {
		return (
			<EmptyState
				icon={ProfileIcon}
				title="Vrata demo app"
				text="A site with its own forms. Its server signs people in through the API of Vrata."
			>
				<Link href="/account/sign-in" className={buttonClasses({ size: 'lg' })}>
					<SignInIcon className="size-5" />
					Sign in
				</Link>
				<Link
					href="/account/register"
					className={buttonClasses({ variant: 'outline', size: 'lg' })}
				>
					Create an account
				</Link>
			</EmptyState>
		);
	}
	const { signedIn } = session;
	return (
		<div className="flex flex-col gap-5">
			<div className="flex flex-wrap items-center justify-between gap-4">
				<div>
					<h1>You’re signed in</h1>
					<p className="mt-1 text-muted-foreground">
						Tokens refreshed: {signedIn.refreshes}
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					<ActionButton action="/auth/refresh" label="Refresh tokens" />
					<ActionButton action="/auth/logout" label="Sign out" />
				</div>
			</div>
			<Claims title="ID token" claims={signedIn.claims} />
			<Claims title="User info" claims={(await userInfo(signedIn)) ?? {}} />
		</div>
	);
}

function Claims({
	title,
	claims,
}: {
	readonly title: string;
	readonly claims: Readonly<Record<string, unknown>>;
}) {
	return (
		<Card title={title}>
			<dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
				{Object.entries(claims).map(([name, value]) => (
					<div key={name} className="contents">
						<dt className="font-mono text-muted-foreground">{name}</dt>
						<dd className="font-mono wrap-anywhere">
							{typeof value === 'string' ? value : JSON.stringify(value)}
						</dd>
					</div>
				))}
			</dl>
		</Card>
	);
}
