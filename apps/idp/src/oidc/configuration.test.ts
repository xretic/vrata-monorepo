// SPDX-License-Identifier: Apache-2.0
import { errors, type KoaContextWithOIDC } from 'oidc-provider';
import { describe, expect, it } from 'vitest';
import {
	ADMIN_SESSION,
	DEFAULT_TTL,
	END_USER_SESSION,
	realmSession,
	remainingSeconds,
	buildProviderConfiguration,
	cookieNames,
	realmIssuer,
	REQUEST_ID,
	renderError,
	type RealmProviderInput,
	validateExtraClientMetadata,
} from './configuration.js';
import { memoryAdapter } from './test-support.js';

const input: RealmProviderInput = {
	realm: 'acme',
	signInPages: true,
	publicAuthUrl: 'https://auth.example.test',
	cookieKeys: ['test-cookie-key-generated-at-runtime-0123456789'],
	jwks: [{ kty: 'EC', crv: 'P-256', x: 'x', y: 'y', d: 'd', kid: 'k', alg: 'ES256' }],
	adapter: memoryAdapter,
	findAccount: () => undefined,
};

describe('buildProviderConfiguration', () => {
	it('SEC-PROT-09: the issuer is built from configuration only', () => {
		expect(realmIssuer('https://auth.example.test', 'acme')).toBe(
			'https://auth.example.test/realms/acme',
		);
	});

	it('pins the protocol options (apps/idp/AGENTS.md)', () => {
		const config = buildProviderConfiguration(input);
		expect(config.responseTypes).toEqual(['code']);
		expect(config.features?.devInteractions?.enabled).toBe(false);
		expect(config.features?.registration?.enabled).toBe(false);
		expect(config.clientAuthMethods).not.toContain('none');
		expect(config.allowOmittingSingleRegisteredRedirectUri).toBe(false);
		expect(config.ttl).toMatchObject({ AccessToken: 300, AuthorizationCode: 60 });
		expect(config.cookies?.names).toEqual(cookieNames('acme'));
		expect(cookieNames('acme').session).toBe('__Host-vrata-acme-session');
	});

	it('accepts per-realm TTL overrides', () => {
		const config = buildProviderConfiguration({ ...input, ttl: { Session: 1_800 } });
		expect(config.ttl).toMatchObject({ ...DEFAULT_TTL, Session: 1_800 });
	});

	describe('SEC-SESS-05: idle and absolute session limits', () => {
		const HOUR = 3_600;
		const now = () => Math.floor(Date.now() / 1000);
		type TtlFunction = (ctx: KoaContextWithOIDC, entity: Record<string, unknown>) => number;
		const ttlOf = (realm: string, model: 'Session' | 'RefreshToken') => {
			const config = buildProviderConfiguration({
				...input,
				realm,
				...(realm === 'system'
					? { mfa: { required: true, hasFactor: () => Promise.resolve(true) } }
					: {}),
			});
			return (config.ttl as Record<string, unknown>)[model];
		};
		const ctx = {} as KoaContextWithOIDC;

		it('counts the idle limit, capped by what is left of the absolute one', () => {
			expect(remainingSeconds(ADMIN_SESSION, 0)).toBe(30 * 60);
			expect(remainingSeconds(ADMIN_SESSION, 12 * HOUR - 60)).toBe(60);
			expect(remainingSeconds(ADMIN_SESSION, 13 * HOUR)).toBe(1);
			expect(remainingSeconds(END_USER_SESSION, 13 * 24 * HOUR)).toBe(24 * HOUR);
			expect(remainingSeconds(END_USER_SESSION, Number.NaN)).toBe(14 * 24 * HOUR);
		});

		it('takes the limits that an organization has set, for sessions and refresh tokens', () => {
			const limits = realmSession('acme', { idleMinutes: 60, absoluteMinutes: 480 });
			const config = buildProviderConfiguration({
				...input,
				...(limits === undefined ? {} : { session: limits }),
			});
			const ttl = config.ttl as Record<string, TtlFunction>;
			expect(ttl['Session']?.(ctx, { loginTs: now() })).toBe(HOUR);
			expect(ttl['Session']?.(ctx, { loginTs: now() - 8 * HOUR + 60 })).toBeLessThanOrEqual(
				60,
			);
			expect(ttl['RefreshToken']?.(ctx, { authTime: now() })).toBe(HOUR);
			expect(() => ttl['RefreshToken']?.(ctx, { authTime: now() - 8 * HOUR })).toThrow(
				'invalid_grant',
			);
		});

		it('for administrators they can only be stricter', () => {
			const set = (idleMinutes: number, absoluteMinutes: number) =>
				realmSession('system', { idleMinutes, absoluteMinutes });
			expect(set(20_160, 20_160)).toEqual(ADMIN_SESSION);
			expect(set(10, 60)).toEqual({ idleSeconds: 600, absoluteSeconds: 3_600 });
			expect(realmSession('system', undefined)).toBeUndefined();
			expect(realmSession('acme', undefined)).toBeUndefined();
		});

		it('gives administrators 30 minutes idle and 12 hours at most, refresh tokens included', () => {
			const session = ttlOf('system', 'Session') as TtlFunction;
			expect(session(ctx, { loginTs: now() })).toBe(30 * 60);
			expect(session(ctx, { loginTs: now() - 12 * HOUR + 120 })).toBeLessThanOrEqual(120);
			const refresh = ttlOf('system', 'RefreshToken') as TtlFunction;
			expect(refresh(ctx, { iiat: now() })).toBe(30 * 60);
			// Past the limit there is no token at all: one that lives a second could be renewed forever.
			expect(() => refresh(ctx, { iiat: now() - 13 * HOUR })).toThrow(errors.InvalidGrant);
			// The same for a token issued just now for a sign-in 12 hours ago.
			expect(() => refresh(ctx, { iiat: now(), authTime: now() - 12 * HOUR })).toThrow(
				errors.InvalidGrant,
			);
		});

		it('ends an end-user session 14 days after sign-in, however active', () => {
			const session = ttlOf('acme', 'Session') as TtlFunction;
			expect(session(ctx, { loginTs: now() - 10 * 24 * HOUR })).toBeLessThanOrEqual(
				4 * 24 * HOUR,
			);
			expect(ttlOf('acme', 'RefreshToken')).toBe(DEFAULT_TTL.RefreshToken);
		});
	});

	it.each([
		[{ cookieKeys: [] }, 'buildProviderConfiguration: cookie keys are required'],
		[{ jwks: [] }, 'buildProviderConfiguration: signing keys are required'],
		[
			{ jwks: [{ kty: 'oct', k: 'k', alg: 'HS256' }] },
			'buildProviderConfiguration: signing key algorithm is not allowed',
		],
		[
			{ jwks: [{ kty: 'EC', crv: 'P-256' }] },
			'buildProviderConfiguration: signing key algorithm is not allowed',
		],
	])('SEC-PROT-08: refuses %j', (override, message) => {
		expect(() => buildProviderConfiguration({ ...input, ...override })).toThrow(
			new TypeError(message),
		);
	});

	it('SEC-AUTH-11: the system realm cannot be configured without required MFA', () => {
		const hasFactor = () => Promise.resolve(false);
		for (const mfa of [undefined, { required: false, hasFactor }]) {
			expect(() =>
				buildProviderConfiguration({
					...input,
					realm: 'system',
					...(mfa === undefined ? {} : { mfa }),
				}),
			).toThrow(new TypeError('buildProviderConfiguration: the system realm requires MFA'));
		}
		const config = buildProviderConfiguration({
			...input,
			realm: 'system',
			mfa: { required: true, hasFactor },
		});
		expect(config.interactions?.policy?.map((prompt) => prompt.name)).toEqual([
			'login',
			'mfa',
			'consent',
		]);
		expect(config.acrValues).toEqual(['vrata:loa:1', 'vrata:loa:2']);
		expect(config.claims?.['openid']).toEqual(['sub', 'acr', 'amr']);
	});
});

describe('buildProviderConfiguration for browsers', () => {
	it('SEC-API-07: no origin may call the token endpoints, not even one of the console', () => {
		const { clientBasedCORS } = buildProviderConfiguration(input);
		const client = { redirectUris: ['https://app.example.test/callback'] };
		type Arguments = Parameters<NonNullable<typeof clientBasedCORS>>;
		const ask = (origin: string) =>
			clientBasedCORS?.({} as Arguments[0], origin, client as unknown as Arguments[2]);
		for (const origin of ['https://app.example.test', 'https://auth.example.test', 'null'])
			expect(ask(origin)).toBe(false);
	});

	it('SEC-API-02: a realm without sign-in pages has no sign-out and no pushed requests', () => {
		const { features } = buildProviderConfiguration({ ...input, signInPages: false });
		expect(features?.rpInitiatedLogout?.enabled).toBe(false);
		expect(features?.pushedAuthorizationRequests?.enabled).toBe(false);
	});
});

describe('renderError', () => {
	function render(error: unknown, req: object = {}) {
		const ctx = { type: '', body: '', req };
		renderError(
			ctx as unknown as Parameters<typeof renderError>[0],
			{ error } as Parameters<typeof renderError>[1],
		);
		return ctx;
	}

	it('shows a plain OAuth error code', () => {
		const ctx = render('invalid_request');
		expect(ctx.type).toBe('html');
		expect(ctx.body).toContain('<code>invalid_request</code>');
	});

	it('F1.8: names the request, for whoever reads the log', () => {
		expect(render('server_error', { [REQUEST_ID]: 'abc-123' }).body).toContain(
			'<p>Request: <code>abc-123</code></p>',
		);
		expect(render('server_error').body).not.toContain('Request:');
	});

	it.each(['<script>', 'Invalid', '', 'x'.repeat(65), 42])(
		'replaces %j with server_error',
		(error) => {
			const ctx = render(error);
			expect(ctx.body).toContain('<code>server_error</code>');
			expect(ctx.body).not.toContain('<script>');
		},
	);
});

describe('validateExtraClientMetadata', () => {
	it.each(['first_party', 'link_pages'])(
		'accepts a boolean %s and refuses anything else',
		(key) => {
			expect(() => {
				validateExtraClientMetadata(undefined, key, true);
			}).not.toThrow();
			expect(() => {
				validateExtraClientMetadata(undefined, key, undefined);
			}).not.toThrow();
			expect(() => {
				validateExtraClientMetadata(undefined, key, 'yes');
			}).toThrow(expect.objectContaining({ error_description: `${key} must be a boolean` }));
		},
	);
});
