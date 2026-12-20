// SPDX-License-Identifier: Apache-2.0
'use client';

import {
  AlertIcon,
  Button,
  buttonClasses,
  CompassIcon,
  IconTile,
  KeyIcon,
  PasswordIcon,
  RefreshIcon,
  SignInIcon,
} from '@vrata/ui';
import Link from 'next/link';
import { useTranslations } from 'use-intl';
import { SignOutButton } from '../../features/sign-out';

export function NotFoundPage() {
  const t = useTranslations('notFound');
  return (
    <main className="mx-auto max-w-xl px-5 py-[15vh]">
      <IconTile icon={CompassIcon} tone="blue" size="lg" />
      <h1 className="mt-4">{t('title')}</h1>
      <p className="mt-2 mb-6 text-muted-foreground">{t('text')}</p>
      <Link href="/" className={buttonClasses()}>
        {t('home')}
      </Link>
    </main>
  );
}

export interface FailedPageProps {
  readonly onRetry: () => void;
}

/** Says that the page failed, never why: the reason is in the server's log. */
export function FailedPage({ onRetry }: FailedPageProps) {
  const t = useTranslations('failed');
  return (
    <main className="mx-auto max-w-xl px-5 py-[15vh]">
      <IconTile icon={AlertIcon} tone="amber" size="lg" />
      <h1 className="mt-4">{t('title')}</h1>
      <p className="mt-2 mb-6 text-muted-foreground">{t('text')}</p>
      <Button onClick={onRetry}>
        <RefreshIcon className="size-[18px]" />
        {t('retry')}
      </Button>
    </main>
  );
}

/** The idp did not finish the sign-in, or its answer was not for this browser. */
export function SignInFailedPage() {
  const t = useTranslations('signInFailed');
  return (
    <main className="mx-auto max-w-xl px-5 py-[15vh]">
      <IconTile icon={KeyIcon} tone="amber" size="lg" />
      <h1 className="mt-4">{t('title')}</h1>
      <p className="mt-2 mb-6 text-muted-foreground">{t('text')}</p>
      {/* A route handler, not a page: the browser must load it. */}
      <a href="/auth/login" className={buttonClasses()}>
        <SignInIcon className="size-[18px]" />
        {t('retry')}
      </a>
    </main>
  );
}

/** Signed in, but with no administrator role. */
export function NoAccessPage() {
  const t = useTranslations('noAccess');
  return (
    <main className="mx-auto max-w-xl px-5 py-[15vh]">
      <IconTile icon={PasswordIcon} tone="violet" size="lg" />
      <h1 className="mt-4">{t('title')}</h1>
      <p className="mt-2 mb-6 text-muted-foreground">{t('text')}</p>
      <SignOutButton />
    </main>
  );
}
