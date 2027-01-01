// SPDX-License-Identifier: Apache-2.0
// B1.12 acceptance: a flood of sign-ins gets 503 with Retry-After, and the process keeps its memory. With
// the real argon2id, the real limits and the numbers of production; only storage is in memory.

import { Writable } from 'node:stream';
import { hashPassword, randomToken } from '@vrata/crypto';
import { createLogger } from '@vrata/logger';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPasswordAuthenticator } from '../authn/password.js';
import { createWorkLimiter, PASSWORD_WORK } from '../authn/work-limiter.js';
import { createIdpApps, type IdpApps } from '../bootstrap.js';
import { createProviderRegistry } from '../oidc/registry.js';
import { ACCOUNT, PUBLIC_AUTH_URL, REDIRECT_URI, testRealmProvider } from '../oidc/test-support.js';
import { createAttemptLimits } from '../security/attempt-limits.js';
import { createChallenges } from '../security/challenge.js';

const PASSWORD = `${randomToken()}-correct`;
const FLOOD = 500;
const MIB = 1024 * 1024;
const unused = () => Promise.reject(new Error('not part of this test'));
let apps: IdpApps;

beforeAll(async () => {
	const realm = await testRealmProvider('acme');
	const hash = await hashPassword(PASSWORD);
	const passwords = await createPasswordAuthenticator({
		findLogin: (_realmId, email) =>
			Promise.resolve(
				email === ACCOUNT.email
					? { userId: ACCOUNT.id, hash, active: true, readAt: Date.now() / 1000 }
					: undefined,
			),
		currentHash: () => Promise.resolve(hash),
		rehash: () => Promise.resolve(),
	});
	const destination = new Writable({
		write: (_chunk, _encoding, done) => {
			done();
		},
	});
	apps = await createIdpApps(
		// The test plays the proxy: every request comes from an address of its own.
		{ trustedProxyCidrs: ['127.0.0.1/32'] },
		createLogger({ service: 'idp-test', level: 'fatal', destination }),
		{ extensions: [] },
		{
			registry: createProviderRegistry({ load: () => Promise.resolve(realm) }),
			publicAuthUrl: PUBLIC_AUTH_URL,
			interaction: {
				passwords,
				passwordWork: createWorkLimiter(PASSWORD_WORK),
				limits: createAttemptLimits(),
				challenges: createChallenges([randomToken()]),
				limited: () => Promise.resolve(),
				login: () => Promise.resolve(),
				registration: { register: unused },
				emailVerification: { verify: unused },
				passwordReset: { request: unused, complete: unused },
				totp: { enroll: unused, attempt: unused },
			},
		},
	);
}, 60_000);

afterAll(async () => {
	await apps.close();
});

async function openInteraction() {
	const query = new URLSearchParams({
		client_id: 'web',
		redirect_uri: REDIRECT_URI,
		scope: 'openid',
		response_type: 'code',
		code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
		code_challenge_method: 'S256',
	});
	const response = await apps.publicApp.inject({
		method: 'GET',
		url: `/realms/acme/protocol/openid-connect/auth?${query.toString()}`,
	});
	const cookie = ([] as string[])
		.concat(response.headers['set-cookie'] ?? [])
		.map((one) => one.slice(0, one.indexOf(';')))
		.join('; ');
	const uid = /\/interaction\/([\w-]+)$/.exec(response.headers.location ?? '')?.[1] ?? '';
	return { cookie, uid };
}

it('SEC-AUTH-05: a flood of sign-ins gets 503 with Retry-After instead of all the memory (B1.12)', async () => {
	const { cookie, uid } = await openInteraction();
	const signIn = (email: string, password: string, address: string) =>
		apps.publicApp.inject({
			method: 'POST',
			url: `/realms/acme/interaction/${uid}/api/password`,
			headers: {
				origin: PUBLIC_AUTH_URL,
				'content-type': 'application/json',
				'x-forwarded-for': address,
				cookie,
			},
			payload: JSON.stringify({ email, password }),
		});

	const before = process.memoryUsage().rss;
	let highest = before;
	const watch = setInterval(() => {
		highest = Math.max(highest, process.memoryUsage().rss);
	}, 10);
	// A botnet: every guess from its own address, at its own account, so that no limit stops it.
	const answers = await Promise.all(
		Array.from({ length: FLOOD }, (_, index) =>
			signIn(
				`user${String(index)}@example.test`,
				'not the password',
				`198.51.${String(index >> 8)}.${String(index & 255)}`,
			),
		),
	);
	clearInterval(watch);

	const busy = answers.filter((answer) => answer.statusCode === 503);
	const checked = answers.filter((answer) => answer.statusCode === 401);
	expect(busy.length + checked.length).toBe(FLOOD);
	expect(checked.length).toBeGreaterThanOrEqual(PASSWORD_WORK.concurrency + PASSWORD_WORK.queue);
	expect(busy.length).toBeGreaterThan(FLOOD / 2);
	for (const answer of busy) {
		expect(answer.headers['retry-after']).toBe('1');
		expect(answer.json()).toEqual({ error: 'rate_limited' });
	}
	// All at once would take 500 × 64 MiB = 31 GiB; four at a time take 256 MiB. The rest is room for
	// everything else in the process.
	expect((highest - before) / MIB).toBeLessThan(1_024);

	// Afterwards it works as before.
	const right = await signIn(ACCOUNT.email, PASSWORD, '203.0.113.7');
	expect(right.statusCode).toBe(200);
}, 60_000);
