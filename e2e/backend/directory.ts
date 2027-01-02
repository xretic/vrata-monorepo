// SPDX-License-Identifier: Apache-2.0
// Sample people, mail and one-time links, in memory.
import { accountLink, siteLink, type AccountLinkPage } from '@vrata/contracts/links';
import { base64url } from 'jose';
import { Secret, TOTP } from 'otpauth';
import { SAMPLE_PEOPLE } from './samples.ts';
import { ORIGINS, readGenerated, type Realm } from './settings.ts';

export interface Person {
	readonly id: string;
	readonly realm: Realm;
	email: string;
	name: string | null;
	avatar: string | null;
	/** IDs of roles of the organization, for a user of its sites. */
	roles: readonly string[];
	password: string | undefined;
	verified: boolean;
	disabled: boolean;
	/** Base32, as in the authenticator app. */
	totp: string | undefined;
	readonly role: 'admin' | 'viewer' | undefined;
	readonly createdAt: string;
	lastLoginAt: string | null;
}

const { password } = readGenerated();
const createdAt = '2026-12-01T09:00:00.000Z';

const person = (
	realm: Realm,
	email: string,
	name: string,
	extra: Partial<Person> = {},
): Person => ({
	id: crypto.randomUUID(),
	realm,
	email,
	name,
	avatar: null,
	roles: [],
	password,
	verified: true,
	disabled: false,
	totp: undefined,
	role: undefined,
	createdAt,
	lastLoginAt: null,
	...extra,
});

const newSecret = () => new Secret({ size: 20 }).base32;

export const people: Person[] = [
	person('default', 'alice@example.test', 'Alice Novak'),
	person('default', 'bohdan@example.test', 'Bohdan Kovalenko'),
	person('default', 'carol@example.test', 'Carol Marek'),
	person('default', 'emil@example.test', 'Emil Dvorak'),
	person('default', 'greta@example.test', 'Greta Moving'),
	person('default', 'dana@example.test', 'Dana Horak', { totp: newSecret() }),
	...SAMPLE_PEOPLE.map(({ email, name, ...extra }) => person('default', email, name, extra)),
	person('system', 'admin@example.test', 'Olena Admin', { role: 'admin', totp: newSecret() }),
	person('system', 'reader@example.test', 'Petr Reader', { role: 'viewer', totp: newSecret() }),
	person('system', 'forgetful@example.test', 'Filip Forgetful', {
		role: 'viewer',
		totp: newSecret(),
	}),
	person('system', 'nobody@example.test', 'Nina Nobody', { totp: newSecret() }),
	person('system', 'first@example.test', 'First Admin', { role: 'admin', password: undefined }),
];

export const findPerson = (realm: Realm, email: string) =>
	people.find((one) => one.realm === realm && one.email === email.toLowerCase());

export const checkCode = (secret: string, code: string) =>
	new TOTP({ secret: Secret.fromBase32(secret) }).validate({ token: code, window: 1 }) !== null;

export function register(realm: Realm, email: string, newPassword: string): Person {
	const created = person(realm, email.toLowerCase(), '', {
		name: null,
		password: newPassword,
		verified: false,
	});
	people.push(created);
	return created;
}

export const startEnrollment = (one: Person) => {
	const secret = newSecret();
	const totp = new TOTP({ issuer: 'Vrata', label: one.email, secret: Secret.fromBase32(secret) });
	return { secret, uri: totp.toString() };
};

interface Link {
	readonly person: Person;
	readonly page: AccountLinkPage;
}
const links = new Map<string, Link>();
export const mail: { readonly to: string; readonly link: string }[] = [];

export function sendLink(one: Person, page: AccountLinkPage, viaSite = false): void {
	const token = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
	links.set(token, { person: one, page });
	mail.push({
		to: one.email,
		link: viaSite
			? siteLink(`${ORIGINS.demo}/account/${page}`, token)
			: accountLink(`${ORIGINS.auth}/realms/${one.realm}`, page, token),
	});
}

/** Each token works once. */
export function takeLink(realm: Realm, page: AccountLinkPage, token: string, use: boolean) {
	const link = links.get(token);
	if (link?.person.realm !== realm || link.page !== page) return undefined;
	if (use) links.delete(token);
	return link.person;
}

// The bootstrap link of the first administrator (docs/operations, `vrata admin bootstrap`).
for (const one of people) if (one.password === undefined) sendLink(one, 'reset-password');
