// SPDX-License-Identifier: Apache-2.0
import { buttonClasses, SignInIcon } from '@vrata/ui';
import Link from 'next/link';
import { readSession } from '../server/session';
import { userInfo } from '../server/vrata';
import { ActionButton } from './action-button';

export default async function Page() {
	const session = await readSession();
	if (session === undefined || !('signedIn' in session)) {
		return (
			<>
				<h1>Vrata demo app</h1>
				<p className="text-muted-foreground">
					A site with its own forms. Its server signs people in through the API of Vrata.
				</p>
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
			</>
		);
	}
	const { signedIn } = session;
	return (
		<>
			<h1>You’re signed in</h1>
			<Claims title="ID token" claims={signedIn.claims} />
			<Claims title="User info" claims={(await userInfo(signedIn)) ?? {}} />
			<p className="text-muted-foreground">Tokens refreshed: {signedIn.refreshes}</p>
			<div className="flex gap-3">
				<ActionButton action="/auth/refresh" label="Refresh tokens" />
				<ActionButton action="/auth/logout" label="Sign out" />
			</div>
		</>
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
		<section aria-label={title} className="rounded-xl border border-border bg-surface p-5">
			<h2>{title}</h2>
			<dl className="mt-4 grid gap-x-6 gap-y-1 sm:grid-cols-[10rem_1fr]">
				{Object.entries(claims).map(([name, value]) => (
					<div key={name} className="contents">
						<dt className="font-mono text-muted-foreground">{name}</dt>
						<dd className="font-mono wrap-anywhere">
							{typeof value === 'string' ? value : JSON.stringify(value)}
						</dd>
					</div>
				))}
			</dl>
		</section>
	);
}
