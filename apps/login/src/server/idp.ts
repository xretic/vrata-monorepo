// SPDX-License-Identifier: Apache-2.0
// The idp's internal listener (SEC-NET-02, docs/architecture/routing-and-origins.md). This code
// passes on what the idp says and decides nothing itself (ADR-0013).
import 'server-only';

import { realmLook, type RealmLook } from '@vrata/contracts/branding';
import {
	challengeRequired,
	CLIENT_ADDRESS_HEADER,
	clientAddress,
	interactionDetails,
	interactionError,
	weakPassword,
	type InteractionDetails,
} from '@vrata/contracts/interaction';
import { cookies } from 'next/headers';
import type { z } from 'zod';
import { getConfig } from './config';

const TIMEOUT_MS = 5_000;

async function call(path: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
	const response = await fetch(`${getConfig().idpInternalUrl}${path}`, {
		...init,
		cache: 'no-store',
		redirect: 'error',
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	return { status: response.status, body: await response.json() };
}

/** Only the two cookies of this interaction, never the idp session of the visitor. */
async function interactionCookies(realm: string): Promise<string> {
	const store = await cookies();
	const name = `vrata-${realm}-interaction`;
	return [name, `${name}.sig`]
		.flatMap((key) => {
			const value = store.get(key)?.value;
			return value !== undefined && /^[A-Za-z0-9_-]+$/.test(value) ? [`${key}=${value}`] : [];
		})
		.join('; ');
}

export type Interaction =
	| { readonly state: 'open'; readonly details: InteractionDetails }
	| { readonly state: 'expired' | 'unknown-realm' };

/** Throws when the idp does not answer or breaks the contract. */
export async function readInteraction(realm: string, uid: string): Promise<Interaction> {
	const { status, body } = await call(
		`/realms/${encodeURIComponent(realm)}/interaction/${encodeURIComponent(uid)}`,
		{ headers: { Cookie: await interactionCookies(realm) } },
	);
	if (status === 200) return { state: 'open', details: interactionDetails.parse(body) };
	const { error } = interactionError.parse(body);
	if (error === 'not_found') return { state: 'unknown-realm' };
	if (error === 'interaction_expired') return { state: 'expired' };
	throw new Error(`idp refused to describe the interaction: ${error}`);
}

/**
 * How the pages of a realm look. Never a reason not to show them: without an answer they look like
 * Vrata, and whatever else is wrong the page itself finds out.
 */
export async function readLook(realm: string): Promise<RealmLook | undefined> {
	try {
		const { status, body } = await call(`/realms/${encodeURIComponent(realm)}/branding`, {});
		return status === 200 ? realmLook.parse(body) : undefined;
	} catch {
		console.error('idp did not say how the realm looks');
		return undefined;
	}
}

/**
 * Who is asking, for the limits and the audit log of the idp (SEC-AUTH-04, SEC-DATA-05). The proxy
 * adds the address it saw at the end; anything before that is the client's own claim (SEC-NET-04).
 */
function browser(headers: Headers): Record<string, string> {
	const nearest = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
	const address = clientAddress.safeParse(nearest);
	return {
		// Empty rather than missing: `fetch` would name itself.
		'User-Agent': headers.get('user-agent') ?? '',
		...(address.success ? { [CLIENT_ADDRESS_HEADER]: address.data } : {}),
	};
}

/** Sends an account action and answers with what the contract allows, and nothing else. */
export async function forwardAccountAction(
	realm: string,
	action: 'verify-email' | 'password-reset/request' | 'password-reset/complete',
	input: object,
	accepted: z.ZodType<object>,
	from: Headers,
): Promise<Response> {
	const headers = { 'Cache-Control': 'no-store' };
	try {
		const { status, body } = await call(
			`/realms/${encodeURIComponent(realm)}/account/${action}`,
			{
				method: 'POST',
				headers: { ...browser(from), 'Content-Type': 'application/json' },
				body: JSON.stringify(input),
			},
		);
		if (status === 200) return Response.json(accepted.parse(body), { headers });
		const refused = weakPassword.or(challengeRequired).or(interactionError).parse(body);
		return Response.json(refused, { status, headers });
	} catch {
		// Also when the answer breaks the contract; its content is never logged: it may echo input.
		console.error(`idp did not answer the account action ${action}`);
		return Response.json({ error: 'unavailable' }, { status: 503, headers });
	}
}
