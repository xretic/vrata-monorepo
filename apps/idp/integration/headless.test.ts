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
	registerUser,
	revokeUserSessions,
	schema,
	setClientHeadless,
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
const idp = createDatabase(config.database);
let runtime: OidcRuntime;
let apps: IdpApps;
let acme: Organization;
let beta: Organization;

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
	const actor = { adminId: 'integration' };
	const created = await createClient(
		admin.db,
		loadKeyringFile(config.kekFile),
		realm.id,
		{
			clientId,
			type: 'confidential',
			firstParty: false,
			name: 'Site',
			redirectUris: ['https://site.example.test/callback'],
			postLogoutRedirectUris: [],
			grantTypes: ['authorization_code', 'refresh_token'],
		},
		actor,
	);
	if (!created.ok || created.secret === undefined) throw new Error('no client');
	const enabled = await setClientHeadless(admin.db, realm.id, clientId, true, actor);
	expect(enabled.ok).toBe(true);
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
	await Promise.all([runtime.close(), idp.close(), admin.close()]);
});

const basic = ({ clientId, secret }: Organization) =>
	`Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`;

/** `site` calls the API of `at` for a user who types `password`. */
function signIn(site: Organization, at: Organization, password: string) {
	return apps.publicApp.inject({
		method: 'POST',
		url: `/realms/${at.slug}/api/v1/sign-in`,
		headers: { 'content-type': 'application/json', authorization: basic(site) },
		payload: JSON.stringify({
			email: EMAIL,
			password,
			user_ip: '203.0.113.7',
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
		await revokeUserSessions(admin.db, realmId, userId, { adminId: 'integration' });
		expect((await second(revoked, code(1))).json()).toEqual(refused);
	});

	it('SEC-API-02: turning the API off works at once', async () => {
		const actor = { adminId: 'integration' };
		await setClientHeadless(admin.db, beta.realmId, beta.clientId, false, actor);
		expect((await signIn(beta, beta, beta.password)).json()).toEqual({
			error: 'invalid_client',
		});
	});
});
