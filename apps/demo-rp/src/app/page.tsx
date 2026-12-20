// SPDX-License-Identifier: Apache-2.0
import {
  ApplicationsIcon,
  buttonClasses,
  IconTile,
  IdentityIcon,
  ProfileIcon,
  SignInIcon,
  SuccessIcon,
  type IconTileProps,
} from '@vrata/ui';
import { readSession } from '../server/session';
import { userInfo } from '../server/vrata';
import { ActionButton } from './action-button';

export default async function Page({ searchParams }: PageProps<'/'>) {
  const session = await readSession();
  if (session === undefined || !('signedIn' in session)) {
    return (
      <>
        <IconTile icon={ApplicationsIcon} tone="blue" size="lg" />
        <h1>Vrata demo app</h1>
        {'failed' in (await searchParams) && (
          <p role="alert">Sign-in didn’t finish. Nothing was changed.</p>
        )}
        <p className="text-muted-foreground">An example of an application that uses Vrata.</p>
        {/* A route handler, not a page: the browser must load it. */}
        <a href="/auth/login" className={buttonClasses({ size: 'lg' })}>
          <SignInIcon className="size-5" />
          Sign in with Vrata
        </a>
      </>
    );
  }
  const { signedIn } = session;
  return (
    <>
      <IconTile icon={SuccessIcon} size="lg" />
      <h1>You’re signed in</h1>
      <Claims icon={IdentityIcon} tone="violet" title="ID token" claims={signedIn.claims} />
      <Claims
        icon={ProfileIcon}
        tone="blue"
        title="User info"
        claims={(await userInfo(signedIn)) ?? {}}
      />
      <p className="text-muted-foreground">Tokens refreshed: {signedIn.refreshes}</p>
      <div className="flex gap-3">
        <ActionButton action="/auth/refresh" label="Refresh tokens" />
        <ActionButton action="/auth/logout" label="Sign out" />
      </div>
    </>
  );
}

function Claims({
  icon,
  tone,
  title,
  claims,
}: Pick<IconTileProps, 'icon' | 'tone'> & {
  readonly title: string;
  readonly claims: Readonly<Record<string, unknown>>;
}) {
  return (
    <section aria-label={title} className="rounded-xl border border-border bg-surface p-5">
      <div className="flex items-center gap-3">
        <IconTile icon={icon} tone={tone} size="sm" />
        <h2>{title}</h2>
      </div>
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
