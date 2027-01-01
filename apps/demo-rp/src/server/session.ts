// SPDX-License-Identifier: Apache-2.0
// Sessions on the server: the browser gets a random ID, never a token. A real application keeps
// them in its database or cache; this demo keeps them in memory and loses them on restart.
import 'server-only';

import { cookies } from 'next/headers';
import { randomState } from 'openid-client';

export interface PendingSignIn {
	readonly state: string;
	readonly nonce: string;
	readonly codeVerifier: string;
}

export interface SignedIn {
	readonly accessToken: string;
	readonly refreshToken: string | undefined;
	readonly claims: Readonly<Record<string, unknown>>;
	readonly subject: string;
	/** How often the tokens were refreshed. */
	readonly refreshes: number;
	/** On Vrata's pages or with our own form; signing out differs. */
	readonly via: 'redirect' | 'form';
}

/** The password was right, the code of the authenticator app is still missing (headless.ts). */
interface SecondStep {
	readonly authSession: string;
	readonly codeVerifier: string;
}

export type Session =
	| { readonly pending: PendingSignIn }
	| { readonly secondStep: SecondStep }
	| { readonly signedIn: SignedIn };

const COOKIE = '__Host-demo-session';
const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;
const LIFETIME_MS = 60 * 60 * 1_000;
const MAX_SESSIONS = 1_000;

// Next.js loads this module separately for pages and for route handlers.
const shared = globalThis as typeof globalThis & {
	demoSessions?: Map<string, { session: Session; expiresAt: number }>;
};
const sessions = (shared.demoSessions ??= new Map());

export async function readSession(): Promise<Session | undefined> {
	const id = (await cookies()).get(COOKIE)?.value;
	const entry = id === undefined ? undefined : sessions.get(id);
	return entry !== undefined && entry.expiresAt > Date.now() ? entry.session : undefined;
}

/** Always under a new ID, so an ID from before sign-in is worth nothing after it. */
export async function startSession(session: Session): Promise<void> {
	const store = await cookies();
	sessions.delete(store.get(COOKIE)?.value ?? '');
	const oldest = sessions.keys().next().value;
	if (sessions.size >= MAX_SESSIONS && oldest !== undefined) sessions.delete(oldest);
	const id = randomState();
	sessions.set(id, { session, expiresAt: Date.now() + LIFETIME_MS });
	store.set(COOKIE, id, COOKIE_OPTIONS);
}

export async function endSession(): Promise<void> {
	const store = await cookies();
	sessions.delete(store.get(COOKIE)?.value ?? '');
	store.delete({ name: COOKIE, ...COOKIE_OPTIONS });
}
