// SPDX-License-Identifier: Apache-2.0
// The headless sign-in API (B1.29) with the production wiring and storage: two organizations, each
// with a site of its own and an account for the same e-mail address.

import { idpConfig, loadConfigOrExit } from '@vrata/config';
import {
	hashPassword,
	generateTotpSecret,
	loadKeyringFile,
	randomToken,
	totpCode,
	totpStep,
} from '@vrata/crypto';
import {
	attemptTotp,
	createClient,
	createDatabase,
	findRealmBySlug,
	mintEmailToken,
	registerUser,
	revokeUserSessions,
	schema,
	startTotpEnrollment,
} from '@vrata/db';
import { createLogger } from '@vrata/logger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIdpApps, type IdpApps } from '../src/bootstrap.js';
import { createOidcRuntime, type OidcRuntime } from '../src/oidc/runtime.js';
import { connect } from './stack.js';

// RFC 7636 appendix B example pair.
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const EMAIL = `${randomToken(16)}@example.test`;

interface Organization {
	readonly slug: string;
	readonly realmId: string;
	readonly clientId: string;
	readonly secret: string;
	readonly userId: string;
	readonly password: string;
}

const config = loadConfigOrExit(idpConfig);
const admin = connect('vrata_admin');
const worker = connect('vrata_worker');
const idp = createDatabase(config.database);
let runtime: OidcRuntime;
let apps: IdpApps;
let acme: Organization;
let beta: Organization;

/** Somebody who may change organizations: every change asks who they are (SEC-ORG-04). */
async function createOperator(): Promise<string> {
	const system = await findRealmBySlug(admin.db, 'system');
	if (system === undefined) throw new Error('no system realm');
	const [person] = await admin.db
		.insert(schema.users)
		.values({ realmId: system.id, email: `operator-${randomToken(16)}@example.test` })
		.returning({ id: schema.users.id });
	const [role] = await admin.db
		.insert(schema.roles)
		.values({ realmId: system.id, name: 'admin' })
		.onConflictDoUpdate({
			target: [schema.roles.realmId, schema.roles.name],
			set: { name: 'admin' },
		})
		.returning({ id: schema.roles.id });
	if (person === undefined || role === undefined) throw new Error('no operator');
	await admin.db
		.insert(schema.userRoles)
		.values({ realmId: system.id, userId: person.id, roleId: role.id });
	return person.id;
}

async function createOrganization(): Promise<Organization> {
	const name = randomToken(16)
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '');
	const slug = `hl-${name}`.slice(0, 30);
	const [realm] = await admin.db
		.insert(schema.realms)
		.values({ slug, displayName: 'Headless' })
		.returning({ id: schema.realms.id });
	if (realm === undefined) throw new Error('no realm');
	const clientId = `site-${name}`;
	const actor = { adminId: await createOperator() };
	const created = await createClient(
		admin.db,
		loadKeyringFile(config.kekFile),
		realm.id,
		{
			clientId,
			name: 'Site',
			verifyEmailUri: 'https://site.example.test/verify',
			resetPasswordUri: 'https://site.example.test/reset',
		},
		actor,
	);
	if (!created.ok) throw new Error('no client');
	const password = `${randomToken()}-pw`;
	const { userId } = await registerUser(idp.db, {
		realmId: realm.id,
		email: EMAIL,
		passwordHash: await hashPassword(password),
	});
	return { slug, realmId: realm.id, clientId, secret: created.secret, userId, password };
}

beforeAll(async () => {
	[acme, beta] = await Promise.all([createOrganization(), createOrganization()]);
	const logger = createLogger({ service: 'idp-integration', level: 'warn' });
	runtime = await createOidcRuntime(config, logger);
	apps = await createIdpApps({ trustedProxyCidrs: [] }, logger, { extensions: [] }, runtime);
});

afterAll(async () => {
	await apps.close();
	await Promise.all([runtime.close(), idp.close(), admin.close(), worker.close()]);
});

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

const basic = ({ clientId, secret }: Organization) =>
	`Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`;

/** `site` calls the API of `at` for a user who types `password`. */
function signIn(site: Organization, at: Organization, password: string, address = '203.0.113.7') {
	return apps.publicApp.inject({
		method: 'POST',
		url: `/realms/${at.slug}/api/v1/sign-in`,
		headers: { 'content-type': 'application/json', authorization: basic(site) },
		payload: JSON.stringify({
			email: EMAIL,
			password,
			user_ip: address,
			scope: 'openid offline_access',
			code_challenge: CHALLENGE,
			code_challenge_method: 'S256',
		}),
	});
}

function token(site: Organization, at: Organization, params: Record<string, string>) {
	return apps.publicApp.inject({
		method: 'POST',
		url: `/realms/${at.slug}/protocol/openid-connect/token`,
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			authorization: basic(site),
		},
		payload: new URLSearchParams(params).toString(),
	});
}

describe('headless sign-in on real storage', () => {
	it('SEC-API-01: a site signs users in to its own organization and to no other', async () => {
		for (const [site, other] of [
			[acme, beta],
			[beta, acme],
		] as const) {
			expect((await signIn(site, site, site.password)).statusCode).toBe(200);
			const foreign = await signIn(site, other, other.password);
			expect(foreign.statusCode).toBe(401);
			expect(foreign.json()).toEqual({ error: 'invalid_client' });
			expect((await signIn(site, site, other.password)).json()).toEqual({
				error: 'invalid_credentials',
			});
		}
	});

	it('SEC-API-03: the code gives tokens for the user of this organization, once', async () => {
		const signedIn = await signIn(acme, acme, acme.password);
		const { authorization_code: code } = signedIn.json<{ authorization_code: string }>();
		const exchange = { grant_type: 'authorization_code', code, code_verifier: VERIFIER };
		expect((await token(beta, beta, exchange)).statusCode).toBe(400);
		const response = await token(acme, acme, exchange);
		expect(response.statusCode).toBe(200);
		const tokens = response.json<{ id_token: string; refresh_token: string }>();
		const claims: unknown = JSON.parse(
			Buffer.from(tokens.id_token.split('.')[1] ?? '', 'base64url').toString(),
		);
		expect(claims).toMatchObject({
			iss: `${config.publicAuthUrl}/realms/${acme.slug}`,
			aud: acme.clientId,
			sub: acme.userId,
		});
		const refreshed = await token(acme, acme, {
			grant_type: 'refresh_token',
			refresh_token: tokens.refresh_token,
		});
		expect(refreshed.statusCode).toBe(200);
		expect((await token(acme, acme, exchange)).statusCode).toBe(400);
	});

	it('SEC-API-04: the second step ends with the sign-ins of the user, and works once', async () => {
		const secret = generateTotpSecret();
		const step = totpStep(new Date());
		const keyring = loadKeyringFile(config.kekFile);
		const now = Math.floor(Date.now() / 1000);
		const { realmId, userId } = acme;
		await startTotpEnrollment(idp.db, keyring, realmId, userId, secret, now);
		const code = (offset: number) => totpCode(secret, step + offset);
		expect(await attemptTotp(idp.db, keyring, realmId, userId, code(-1), now)).toMatchObject({
			ok: true,
		});
		const password = async () => {
			const response = await signIn(acme, acme, acme.password);
			expect(response.statusCode).toBe(403);
			return response.json<{ auth_session: string }>().auth_session;
		};
		const second = (session: string, typed: string, site = acme) =>
			apps.publicApp.inject({
				method: 'POST',
				url: `/realms/${site.slug}/api/v1/sign-in/totp`,
				headers: { 'content-type': 'application/json', authorization: basic(site) },
				payload: JSON.stringify({
					auth_session: session,
					code: typed,
					user_ip: '203.0.113.7',
				}),
			});
		const refused = { error: 'invalid_session' };
		const session = await password();
		expect((await second(session, code(0), beta)).json()).toEqual(refused);
		const revoked = await password();
		// The code of this step and the next one, both valid: still only one sign-in.
		const both = await Promise.all([second(session, code(0)), second(session, code(1))]);
		expect(both.filter((response) => response.statusCode === 200)).toHaveLength(1);
		expect((await second(session, code(1))).json()).toEqual(refused);
		const actor = { adminId: await createOperator() };
		expect(await revokeUserSessions(admin.db, realmId, userId, actor)).toMatchObject({
			ok: true,
		});
		expect((await second(revoked, code(1))).json()).toEqual(refused);
	});

	it('SEC-API-02: an organization has no sign-in page of ours', async () => {
		for (const path of ['auth', 'logout', 'ext/par/request']) {
			const url = `/realms/${acme.slug}/protocol/openid-connect/${path}`;
			const response = await apps.publicApp.inject({ method: 'GET', url });
			expect(response.statusCode, path).toBe(404);
		}
	});

	it('SEC-AUTH-07: no sign-in with the old password that runs alongside a reset survives', async () => {
		const link = await mintEmailToken(
			worker.db,
			beta.realmId,
			{ userId: beta.userId, email: EMAIL },
			'reset_password',
		);
		const fresh = `${randomToken()}-new`;
		const running = Array.from({ length: 10 }, async (_, index) => {
			await sleep(index * 40);
			// SEC-AUTH-04: from one address they would run into the limits.
			return signIn(beta, beta, beta.password, `203.0.113.${String(20 + index)}`);
		});
		await sleep(120);
		const reset = await apps.publicApp.inject({
			method: 'POST',
			url: `/realms/${beta.slug}/api/v1/password-reset/complete`,
			headers: { 'content-type': 'application/json', authorization: basic(beta) },
			payload: JSON.stringify({ token: link, password: fresh, user_ip: '203.0.113.7' }),
		});
		expect(reset.json()).toEqual({ result: 'password_changed' });
		const redeem = (response: Awaited<ReturnType<typeof signIn>>) =>
			token(beta, beta, {
				grant_type: 'authorization_code',
				code: response.json<{ authorization_code: string }>().authorization_code,
				code_verifier: VERIFIER,
			});
		for (const response of await Promise.all(running)) {
			expect([200, 401]).toContain(response.statusCode);
			if (response.statusCode === 200) expect((await redeem(response)).statusCode).toBe(400);
		}
		// The owner signs in with the new password; the old one is gone.
		await sleep(1_100);
		expect((await signIn(beta, beta, beta.password)).statusCode).toBe(401);
		const owner = await signIn(beta, beta, fresh);
		expect((await redeem(owner)).statusCode).toBe(200);
	});
});
