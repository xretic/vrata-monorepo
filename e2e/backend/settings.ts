// SPDX-License-Identifier: Apache-2.0
// Where everything listens and what `prepare.ts` generated. Nothing here is a real secret: the
// values are made for each checkout, kept in `.tmp/` and good only on this machine.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const TMP = new URL('../.tmp/', import.meta.url);

export const ORIGINS = {
	auth: 'https://localhost:3400',
	console: 'https://localhost:3401',
	demo: 'https://localhost:3402',
} as const;

/** Plain http, reachable on this machine only. */
export const PORTS = {
	login: 3410,
	console: 3411,
	demo: 3412,
	idpPublic: 3420,
	idpInternal: 3421,
	adminApi: 3422,
	valkey: 3423,
	/** Reads the e-mails, as Mailpit's API does in the full stack. */
	mail: 3424,
	/** Answers once the whole stack is up. */
	ready: 3425,
} as const;

export const REALMS = ['default', 'system'] as const;
export type Realm = (typeof REALMS)[number];
export const REALM_NAMES: Readonly<Record<Realm, string>> = {
	default: 'Example Shop',
	system: 'Vrata administration',
};

const generated = z.object({
	consoleClientSecret: z.string(),
	demoClientSecret: z.string(),
	sessionKey: z.string(),
	valkeyPassword: z.string(),
	cookieKey: z.string(),
	/** Password of every sample user. */
	password: z.string(),
});

export function readGenerated() {
	return generated.parse(JSON.parse(readFileSync(new URL('generated.json', TMP), 'utf8')));
}
