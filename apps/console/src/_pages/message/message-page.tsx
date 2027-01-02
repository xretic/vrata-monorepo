// SPDX-License-Identifier: Apache-2.0
'use client';

import {
	AlertIcon,
	Button,
	buttonClasses,
	DangerIcon,
	EmptyState,
	type EmptyStateProps,
	PasswordIcon,
	RefreshIcon,
	SignInIcon,
} from '@vrata/ui';
import Link from 'next/link';
import { useTranslations } from 'use-intl';
import { SignOutButton } from '../../features/sign-out';

/** Alone on the page, a little above the middle. */
function Message(props: EmptyStateProps) {
	return (
		<main className="flex min-h-dvh flex-col justify-center bg-canvas pb-[10vh]">
			<EmptyState {...props} />
		</main>
	);
}

export function NotFoundPage() {
	const t = useTranslations('notFound');
	return (
		<Message icon={AlertIcon} tone="neutral" title={t('title')} text={t('text')}>
			<Link href="/" className={buttonClasses()}>
				{t('home')}
			</Link>
		</Message>
	);
}

export interface FailedPageProps {
	readonly onRetry: () => void;
}

/** Says that the page failed, never why: the reason is in the server's log. */
export function FailedPage({ onRetry }: FailedPageProps) {
	const t = useTranslations('failed');
	return (
		<Message icon={DangerIcon} tone="rose" title={t('title')} text={t('text')}>
			<Button onClick={onRetry}>
				<RefreshIcon className="size-[18px]" />
				{t('retry')}
			</Button>
		</Message>
	);
}

/** The idp did not finish the sign-in, or its answer was not for this browser. */
export function SignInFailedPage() {
	const t = useTranslations('signInFailed');
	return (
		<Message icon={SignInIcon} tone="rose" title={t('title')} text={t('text')}>
			{/* A route handler, not a page: the browser must load it. */}
			<a href="/auth/login" className={buttonClasses()}>
				<SignInIcon className="size-[18px]" />
				{t('retry')}
			</a>
		</Message>
	);
}

/** Signed in, but with no administrator role. */
export function NoAccessPage() {
	const t = useTranslations('noAccess');
	return (
		<Message icon={PasswordIcon} tone="amber" title={t('title')} text={t('text')}>
			<SignOutButton />
		</Message>
	);
}
