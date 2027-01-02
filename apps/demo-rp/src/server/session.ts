// SPDX-License-Identifier: Apache-2.0
// Sessions on the server: the browser gets a random ID, never a token. A real application keeps
// them in its database or cache; this demo keeps them in memory and loses them on restart.
import 'server-only';

import { cookies } from 'next/headers';
import { randomState } from 'openid-client';

export interface SignedIn {
	readonly accessToken: string;
	readonly refreshToken: string | undefined;
	readonly claims: Readonly<Record<string, unknown>>;
	readonly subject: string;
	/** How often the tokens were refreshed. */
	readonly refreshes: number;
}

/** The password was right, the code of the authenticator app is still missing (headless.ts). */
interface SecondStep {
	readonly authSession: string;
	readonly codeVerifier: string;
}

export type Session = { readonly secondStep: SecondStep } | { readonly signedIn: SignedIn };

const COOKIE = '__Host-demo-session';
const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;
const LIFETIME_MS = 60 * 60 * 1_000;
const MAX_SESSIONS = 1_000;

// Next.js loads this module separately for pages and for route handlers.
const shared = globalThis as typeof globalThis & {
	demoSessions?: Map<string, { session: Session; expiresAt: number }>;
	demoRefreshes?: Map<string, Promise<void>>;
};
const sessions = (shared.demoSessions ??= new Map());
const refreshes = (shared.demoRefreshes ??= new Map());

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

/**
 * Replaces the tokens of the session. A refresh token works once, and Vrata takes the second use for theft: two tabs
 * that ask at the same time share one refresh. With several servers this takes a lock in the database or cache.
 */
export async function refreshSession(
	refresh: (signedIn: SignedIn) => Promise<SignedIn>,
): Promise<void> {
	const id = (await cookies()).get(COOKIE)?.value ?? '';
	const entry = sessions.get(id);
	if (entry === undefined || !('signedIn' in entry.session)) return;
	const { signedIn } = entry.session;
	let running = refreshes.get(id);
	if (running === undefined) {
		running = refresh(signedIn)
			.then((next) => {
				entry.session = { signedIn: next };
			})
			.finally(() => refreshes.delete(id));
		refreshes.set(id, running);
	}
	await running;
}

export async function endSession(): Promise<void> {
	const store = await cookies();
	sessions.delete(store.get(COOKIE)?.value ?? '');
	store.delete({ name: COOKIE, ...COOKIE_OPTIONS });
}
