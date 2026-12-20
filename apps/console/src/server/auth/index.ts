// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { getConfig } from '../config';
import { createOidcClient } from './oidc';
import { createSeal } from './seal';
import { createSessionStore } from './session-store';
import { createSessions, SIGN_IN_SECONDS, type Access, type Sessions } from './sessions';
import { connectValkey } from './valkey';

/** SEC-SESS-01: `__Host-` makes the browser insist on Secure, Path=/ and no Domain. */
const SESSION_COOKIE = '__Host-vrata-console';
const SIGN_IN_COOKIE = '__Host-vrata-console-sign-in';
const COOKIE = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

// Next.js loads this module once for pages and once for route handlers; they share one
// connection and one set of running refreshes.
const shared = globalThis as typeof globalThis & { vrataConsoleSessions?: Sessions };

function sessions(): Sessions {
  return (shared.vrataConsoleSessions ??= create());
}

function create(): Sessions {
  const config = getConfig();
  const seal = createSeal(config.sessionKeys.map((key) => key.reveal()));
  return createSessions({
    oidc: createOidcClient(config),
    store: createSessionStore(connectValkey(config.valkey), seal),
    seal,
  });
}

/** For the log: a message can hold parts of the idp's answer, and class names are minified. */
function errorCode(error: unknown): string {
  const code: unknown = error instanceof Error && 'code' in error ? error.code : undefined;
  return typeof code === 'string' && /^[A-Z_]{1,64}$/.test(code) ? code : 'unexpected error';
}

/** Who is signed in. Checked once per request. */
export const getAccess = cache(async (): Promise<Access> => {
  const store = await cookies();
  return sessions().read(store.get(SESSION_COOKIE)?.value);
});

/** For pages: sends the browser to sign in and back to the page it asked for. */
export async function redirectToSignIn(): Promise<never> {
  // `proxy.ts` sets this header on every page request.
  const path = (await headers()).get('x-vrata-path') ?? '/';
  redirect(`/auth/login?${new URLSearchParams({ returnTo: path }).toString()}`);
}

/** Route handler: sends the browser to the idp. */
export async function startSignIn(request: Request): Promise<never> {
  const returnTo = new URL(request.url).searchParams.get('returnTo');
  const started = await sessions()
    .startSignIn(returnTo)
    .catch(() => undefined);
  if (started === undefined) redirect('/auth/failed');
  (await cookies()).set(SIGN_IN_COOKIE, started.cookie, { ...COOKIE, maxAge: SIGN_IN_SECONDS });
  redirect(started.url.href);
}

/** Route handler: the idp sent the browser back with a code or an error. */
export async function finishSignIn(request: Request): Promise<never> {
  const store = await cookies();
  const started = store.get(SIGN_IN_COOKIE)?.value;
  store.delete({ name: SIGN_IN_COOKIE, ...COOKIE });
  const finished = await sessions()
    .finishSignIn(new URL(request.url).search, started, store.get(SESSION_COOKIE)?.value)
    .catch((error: unknown) => {
      console.error(`console sign-in failed: ${errorCode(error)}`);
      return undefined;
    });
  if (finished === undefined) redirect('/auth/failed');
  store.set(SESSION_COOKIE, finished.id, COOKIE);
  redirect(finished.returnTo);
}

/**
 * Route handler, after its Origin check. Answers where the browser goes next; `undefined` if the
 * idp cannot be reached: this browser is signed out of the console, but not yet of the idp.
 */
export async function signOut(): Promise<string | undefined> {
  const store = await cookies();
  const id = store.get(SESSION_COOKIE)?.value;
  // First, so that the browser forgets the ID whatever happens next.
  store.delete({ name: SESSION_COOKIE, ...COOKIE });
  try {
    return (await sessions().signOut(id)).href;
  } catch {
    console.error('console sign-out: the idp did not answer');
    return undefined;
  }
}

export async function dropSession(id: string): Promise<void> {
  await sessions().drop(id);
}
