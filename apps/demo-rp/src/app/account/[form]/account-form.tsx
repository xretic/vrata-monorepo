// SPDX-License-Identifier: Apache-2.0
'use client';

import {
	Button,
	buttonClasses,
	Field,
	FieldError,
	Input,
	OtpInput,
	PasswordInput,
} from '@vrata/ui';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { accountAnswer, type AccountAnswer } from '../../../account-answer';
import { FORMS, type FormName } from './forms';

const ERRORS: Record<Extract<AccountAnswer, { error: string }>['error'], string> = {
	invalid_credentials: 'That is not right. Check what you typed and try again.',
	invalid_request: 'Fill in every field and try again.',
	invalid_session: 'This sign-in took too long. Start again.',
	invalid_token: 'This link has expired or was already used. Ask for a new one.',
	not_found: 'New accounts are closed.',
	rate_limited: 'Too many attempts. Wait a moment and try again.',
	weak_password: 'Choose another password: at least 15 characters and not a common one.',
	unavailable: 'Something went wrong. Try again later.',
};
const DONE: Record<Extract<AccountAnswer, { done: string }>['done'], string> = {
	check_inbox: 'Check your inbox: we sent you an email.',
	email_verified: 'Your email is confirmed. You can sign in now.',
	password_changed: 'Your password is changed. You can sign in now.',
};

/** JSON from our own page, which no other site can send (the server checks `Origin`). */
async function send(action: string, input: Record<string, string>): Promise<AccountAnswer> {
	try {
		const response = await fetch(`/api/account/${action}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(input),
		});
		return accountAnswer.parse(await response.json());
	} catch {
		return { error: 'unavailable' };
	}
}

export function AccountForm({ name }: { readonly name: FormName }) {
	const { asksEmail, password, button } = FORMS[name];
	const [answer, setAnswer] = useState<AccountAnswer>();
	const [step, setStep] = useState<{ readonly key?: string | undefined }>();
	const [code, setCode] = useState('');
	const [busy, setBusy] = useState(false);

	// The one-time token of an e-mail link is in the fragment, which no server and no log sees. Take it
	// out of the address bar at once, so that it is not left in the history.
	const tokenRef = useRef('');
	useEffect(() => {
		const found = new URLSearchParams(window.location.hash.slice(1)).get('token');
		if (found === null) return;
		tokenRef.current = found;
		window.history.replaceState(null, '', window.location.pathname);
	}, []);

	const submit = async (data: FormData) => {
		const typed = (field: string) => {
			const value = data.get(field);
			return typeof value === 'string' ? value : '';
		};
		setBusy(true);
		const next =
			step === undefined
				? await send(name, {
						...(asksEmail ? { email: typed('email') } : { token: tokenRef.current }),
						...(password === undefined ? {} : { password: typed('password') }),
					})
				: await send('code', { code });
		if ('redirectTo' in next) {
			window.location.assign(next.redirectTo);
			return;
		}
		if ('codeNeeded' in next) setStep({ key: next.key });
		if ('error' in next && next.error === 'invalid_session') setStep(undefined);
		setCode('');
		setAnswer(next);
		setBusy(false);
	};

	if (answer !== undefined && 'done' in answer) {
		return (
			<>
				<p role="status">{DONE[answer.done]}</p>
				<Link
					href="/account/sign-in"
					className={buttonClasses({ variant: 'outline', className: 'mt-5' })}
				>
					Sign in
				</Link>
			</>
		);
	}
	return (
		<>
			<form
				noValidate
				method="post"
				className="flex flex-col gap-5"
				onSubmit={(event) => {
					event.preventDefault();
					void submit(new FormData(event.currentTarget));
				}}
			>
				{answer !== undefined && 'error' in answer && (
					<FieldError>{ERRORS[answer.error]}</FieldError>
				)}
				{step === undefined ? (
					<>
						{asksEmail && (
							<Field label="Email">
								{(control) => (
									<Input
										{...control}
										name="email"
										type="email"
										autoComplete="username"
									/>
								)}
							</Field>
						)}
						{password !== undefined && (
							<Field label="Password">
								{(control) => (
									<PasswordInput
										{...control}
										name="password"
										autoComplete={password}
										showLabel="Show"
										hideLabel="Hide"
									/>
								)}
							</Field>
						)}
					</>
				) : (
					<>
						{step.key !== undefined && (
							<p>
								Add this key to your authenticator app:{' '}
								<code className="wrap-anywhere">{step.key}</code>
							</p>
						)}
						<Field label="6-digit code">
							{(control) => (
								<OtpInput {...control} value={code} onValueChange={setCode} />
							)}
						</Field>
					</>
				)}
				<Button type="submit" size="lg" disabled={busy}>
					{step === undefined ? button : 'Confirm'}
				</Button>
			</form>
			{name === 'sign-in' && step === undefined && (
				<nav
					aria-label="Other ways"
					className="mt-3 flex flex-wrap justify-between gap-x-5"
				>
					<Link href="/account/register" className={buttonClasses({ variant: 'link' })}>
						Create an account
					</Link>
					<Link
						href="/account/forgot-password"
						className={buttonClasses({ variant: 'link' })}
					>
						Forgot your password?
					</Link>
				</nav>
			)}
		</>
	);
}
