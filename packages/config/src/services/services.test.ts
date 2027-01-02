// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	loadConfig,
	type ConfigProblem,
	type Environment,
	type Fields,
	type ConfigSpec,
} from '../load.js';
import { publicConfig } from '../public.js';
import { adminApiConfig } from './admin-api.js';
import { consoleConfig } from './console.js';
import { consoleClientConfig } from './console-client.js';
import { demoRpConfig } from './demo-rp.js';
import { legalConfig, loginConfig } from './login.js';
import { idpConfig } from './idp.js';
import { migrateConfig } from './migrate.js';
import { recoverAdminConfig } from './recover-admin.js';
import { rewrapConfig } from './rewrap.js';
import { seedConfig } from './seed.js';
import { workerConfig } from './worker.js';

// Obviously fake secrets, generated at runtime (tests rules). `.corp.internal` is a private-use
// name that the production guard accepts, unlike example.com / *.test.
const fakeSecret = (label: string) => `fake-${label}-${String(Date.now())}`.padEnd(40, 'x');
const files = new Map<string, string>([
	['/run/secrets/pg', `${fakeSecret('pg')}\n`],
	['/run/secrets/valkey', `${fakeSecret('valkey')}\n`],
	['/run/secrets/cookie_keys', `${fakeSecret('cookie-new')}\n${fakeSecret('cookie-old')}\n`],
	['/run/secrets/resend', `${fakeSecret('resend')}\n`],
	['/run/secrets/s3', `${fakeSecret('s3')}\n`],
	['/run/secrets/client', `${fakeSecret('client')}\n`],
	[
		'/run/secrets/session_key',
		`${Buffer.from(fakeSecret('key').slice(0, 32)).toString('base64')}\n`,
	],
	[
		'/run/secrets/rotated_keys',
		`${Buffer.from(fakeSecret('new').slice(0, 32)).toString('base64')}\n${Buffer.from(fakeSecret('old').slice(0, 32)).toString('base64')}\n`,
	],
	[
		'/run/secrets/half_rotated_keys',
		`${Buffer.from(fakeSecret('new').slice(0, 32)).toString('base64')}\nshort\n`,
	],
	['/run/secrets/short_key', `${Buffer.from('short').toString('base64')}\n`],
	['/run/secrets/zero_key', `${Buffer.alloc(32).toString('base64')}\n`],
]);
function readFile(path: string): string {
	const content = files.get(path);
	if (content === undefined) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
	return content;
}

const common: Environment = {
	VRATA_ENV: 'production',
	VRATA_PUBLIC_AUTH_URL: 'https://auth.corp.internal',
	VRATA_DATABASE_HOST: 'postgres',
	VRATA_DATABASE_NAME: 'vrata',
	VRATA_DATABASE_USER: 'vrata_svc',
	VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/pg',
	VRATA_VALKEY_URL: 'redis://valkey:6379',
	VRATA_VALKEY_USER: 'vrata',
	VRATA_VALKEY_PASSWORD_FILE: '/run/secrets/valkey',
};

const validProduction = {
	idp: {
		...common,
		VRATA_KEK_FILE: '/run/secrets/kek',
		VRATA_COOKIE_KEYS_FILE: '/run/secrets/cookie_keys',
		VRATA_TRUSTED_PROXY_CIDRS: '10.213.0.10/32',
	},
	adminApi: { ...common, VRATA_KEK_FILE: '/run/secrets/kek' },
	worker: {
		...common,
		VRATA_PUBLIC_CONSOLE_URL: 'https://console.corp.internal',
		VRATA_RESEND_API_KEY_FILE: '/run/secrets/resend',
		VRATA_MAIL_FROM: 'Acme <no-reply@acme.com>',
	},
} satisfies Record<string, Environment>;

function load<F extends Fields, T>(spec: ConfigSpec<F, T>, env: Environment) {
	const result = loadConfig(spec, { env, readFile });
	if (!result.ok) {
		throw new Error(result.problems.map((problem) => problem.variable).join(', '));
	}
	return result.value;
}

function problems<F extends Fields, T>(
	spec: ConfigSpec<F, T>,
	env: Environment,
): readonly ConfigProblem[] {
	const result = loadConfig(spec, { env, readFile });
	return result.ok ? [] : result.problems;
}

describe.each([
	[
		'idp',
		(extra: Environment) => load(idpConfig, { ...validProduction.idp, ...extra }),
		(extra: Environment) => problems(idpConfig, { ...validProduction.idp, ...extra }),
	],
	[
		'admin-api',
		(extra: Environment) => load(adminApiConfig, { ...validProduction.adminApi, ...extra }),
		(extra: Environment) => problems(adminApiConfig, { ...validProduction.adminApi, ...extra }),
	],
] as const)('storage of %s (ADR-0025)', (_name, configOf, problemsOf) => {
	const s3 = {
		VRATA_STORAGE: 's3',
		VRATA_S3_BUCKET: 'acme-pictures',
		VRATA_S3_REGION: 'eu-central-1',
		VRATA_S3_ACCESS_KEY_ID: 'AKID',
		VRATA_S3_SECRET_ACCESS_KEY_FILE: '/run/secrets/s3',
	};

	it('is a local folder unless it is set', () => {
		expect(configOf({})).toMatchObject({
			storage: { kind: 'local', directory: '/data/media' },
		});
	});

	it('takes a bucket, with its secret from a file', () => {
		const config = configOf(s3);
		expect(config).toMatchObject({ storage: { kind: 's3', bucket: 'acme-pictures' } });
		expect(JSON.stringify(config)).toContain('"secretAccessKey":"[REDACTED]"');
	});

	it.each([
		'VRATA_S3_BUCKET',
		'VRATA_S3_REGION',
		'VRATA_S3_ACCESS_KEY_ID',
		'VRATA_S3_SECRET_ACCESS_KEY',
	])('names %s when it is missing', (variable) => {
		const without = { ...s3, [variable]: undefined, [`${variable}_FILE`]: undefined };
		expect(problemsOf(without)).toEqual([
			{ variable, message: 'is required with VRATA_STORAGE=s3' },
		]);
	});

	it.each([
		['VRATA_S3_BUCKET', 'evil.host/x?'],
		['VRATA_S3_REGION', 'x.evil.host/'],
		['VRATA_S3_ENDPOINT', 'http://127.0.0.1:9000'],
	])('SEC-NET-01: refuses %s=%s in production', (variable, value) => {
		const found = problemsOf({ ...s3, [variable]: value });
		expect(found.map((problem) => problem.variable)).toEqual([variable]);
	});

	it('takes a bucket with dots in its name only behind an endpoint', () => {
		// The certificate of Amazon covers one label before `.s3.`.
		const dotted = { ...s3, VRATA_S3_BUCKET: 'pictures.example.test' };
		expect(problemsOf(dotted).map((problem) => problem.variable)).toEqual(['VRATA_S3_BUCKET']);
		const endpoint = { VRATA_S3_ENDPOINT: 'https://s3.example.test' };
		expect(configOf({ ...dotted, ...endpoint })).toMatchObject({
			storage: { kind: 's3', bucket: 'pictures.example.test' },
		});
	});
});

describe('migrateConfig', () => {
	it('needs only the database, with its password from a file in production', () => {
		const env = {
			VRATA_ENV: 'production',
			VRATA_DATABASE_HOST: 'postgres',
			VRATA_DATABASE_NAME: 'vrata',
			VRATA_DATABASE_USER: 'vrata_owner',
			VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/pg',
		};
		const config = load(migrateConfig, env);
		expect(config.database).toMatchObject({
			host: 'postgres',
			port: 5432,
			user: 'vrata_owner',
		});
		expect(JSON.stringify(config)).toContain('"password":"[REDACTED]"');
		expect(
			problems(migrateConfig, { ...env, VRATA_DATABASE_PASSWORD_FILE: undefined }),
		).toHaveLength(1);
	});
});

describe('idpConfig', () => {
	it('loads a production configuration', () => {
		const config = load(idpConfig, validProduction.idp);
		expect(config.listeners).toEqual({ public: 3000, internal: 3010 });
		expect(config.cookieKeys.length).toBe(2);
		expect(config.kekFile).toBe('/run/secrets/kek');
		expect(config.trustedProxyCidrs).toEqual(['10.213.0.10/32']);
		expect(config.database.password.reveal().startsWith('fake-pg-')).toBe(true);
	});

	it('trusts no proxy when VRATA_TRUSTED_PROXY_CIDRS is unset', () => {
		const config = load(idpConfig, {
			...validProduction.idp,
			VRATA_TRUSTED_PROXY_CIDRS: undefined,
		});
		expect(config.trustedProxyCidrs).toEqual([]);
	});

	it('SEC-ORG-03: nobody registers for the console uninvited unless the operator opens it', () => {
		const check = <F extends Fields>(
			config: ConfigSpec<F, { readonly consoleRegistration: string }>,
			env: Environment,
		) => {
			const choice = (value?: string) => ({ ...env, VRATA_CONSOLE_REGISTRATION: value });
			expect(load(config, choice()).consoleRegistration).toBe('invited');
			expect(load(config, choice('open')).consoleRegistration).toBe('open');
			expect(problems(config, choice('yes')).map(({ variable }) => variable)).toEqual([
				'VRATA_CONSOLE_REGISTRATION',
			]);
		};
		check(idpConfig, validProduction.idp);
		check(adminApiConfig, validProduction.adminApi);
	});

	it('keeps internal endpoints off the public listener', () => {
		const found = problems(idpConfig, {
			...validProduction.idp,
			PORT: '3000',
			INTERNAL_PORT: '3000',
		});
		expect(found.map((problem) => problem.variable)).toEqual(['INTERNAL_PORT']);
	});

	it('SEC-DATA-04: refuses inline cookie keys in production', () => {
		const found = problems(idpConfig, {
			...validProduction.idp,
			VRATA_COOKIE_KEYS_FILE: undefined,
			VRATA_COOKIE_KEYS: fakeSecret('inline'),
		});
		expect(found.map((problem) => problem.variable)).toEqual(['VRATA_COOKIE_KEYS']);
	});

	it('refuses a relative KEK path in production', () => {
		const found = problems(idpConfig, {
			...validProduction.idp,
			VRATA_KEK_FILE: '.secrets/kek',
		});
		expect(found.map((problem) => problem.variable)).toEqual(['VRATA_KEK_FILE']);
	});

	it('refuses to trust every proxy', () => {
		const found = problems(idpConfig, {
			...validProduction.idp,
			VRATA_TRUSTED_PROXY_CIDRS: '0.0.0.0/0',
		});
		expect(found.map((problem) => problem.variable)).toEqual(['VRATA_TRUSTED_PROXY_CIDRS']);
	});
});

describe('adminApiConfig', () => {
	it('derives the admin issuer from the public auth URL (ADR-0010)', () => {
		expect(load(adminApiConfig, validProduction.adminApi).adminIssuer).toBe(
			'https://auth.corp.internal/realms/system',
		);
	});

	it('loads the Valkey connection (cache invalidation, rate limits)', () => {
		const config = load(adminApiConfig, validProduction.adminApi);
		expect(config.valkey.url).toBe('redis://valkey:6379');
		expect(config.valkey.password.reveal().startsWith('fake-valkey-')).toBe(true);
	});

	it('accepts a matching VRATA_ADMIN_ISSUER and refuses any other', () => {
		const matching = {
			...validProduction.adminApi,
			VRATA_ADMIN_ISSUER: 'https://auth.corp.internal/realms/system',
		};
		expect(load(adminApiConfig, matching).adminIssuer).toBe(
			'https://auth.corp.internal/realms/system',
		);
		for (const issuer of [
			'https://auth.corp.internal/realms/default',
			'https://evil.corp.internal/realms/system',
		]) {
			const found = problems(adminApiConfig, {
				...validProduction.adminApi,
				VRATA_ADMIN_ISSUER: issuer,
			});
			expect(found.map((problem) => problem.variable)).toEqual(['VRATA_ADMIN_ISSUER']);
		}
	});
});

describe('workerConfig', () => {
	const development = {
		...validProduction.worker,
		VRATA_ENV: 'development',
		VRATA_RESEND_API_KEY_FILE: undefined,
	};

	it('sends through Resend, with the key from a file', () => {
		const { mail } = load(workerConfig, validProduction.worker);
		expect(mail.from).toBe('Acme <no-reply@acme.com>');
		if (mail.provider.kind !== 'resend') throw new Error('expected Resend');
		expect(mail.provider.apiKey.reveal()).toMatch(/^fake-resend-/);
		expect(JSON.stringify(mail)).not.toContain('fake-resend-');
	});

	it('keeps mails in Mailpit outside production, unless there is a key', () => {
		const provider = (env: Environment) => load(workerConfig, env).mail.provider;
		expect(provider(development)).toEqual({ kind: 'mailpit', url: 'http://127.0.0.1:8025' });
		const url = 'http://10.213.0.11:8025';
		expect(provider({ ...development, VRATA_MAILPIT_URL: url })).toEqual({
			kind: 'mailpit',
			url,
		});
		const key = { VRATA_RESEND_API_KEY: fakeSecret('resend') };
		expect(provider({ ...development, ...key, VRATA_MAILPIT_URL: url }).kind).toBe('resend');
	});

	it('refuses production without a key, or with Mailpit, which would swallow every mail', () => {
		const names = (env: Environment) =>
			problems(workerConfig, env).map((problem) => problem.variable.split(' ')[0]);
		expect(names({ ...validProduction.worker, VRATA_RESEND_API_KEY_FILE: undefined })).toEqual([
			'VRATA_RESEND_API_KEY',
		]);
		expect(
			names({ ...validProduction.worker, VRATA_MAILPIT_URL: 'http://10.213.0.11:8025' }),
		).toEqual(['VRATA_MAILPIT_URL']);
	});

	it('SEC-NET-01: Mailpit is an address, not a name that may point anywhere', () => {
		for (const url of ['http://mailpit:8025', 'http://localhost:8025', 'https://127.0.0.1']) {
			const found = problems(workerConfig, { ...development, VRATA_MAILPIT_URL: url });
			expect(found.map((problem) => problem.variable)).toEqual(['VRATA_MAILPIT_URL']);
		}
	});

	it('builds links to the console only from VRATA_PUBLIC_CONSOLE_URL, which is required', () => {
		expect(load(workerConfig, validProduction.worker).publicConsoleUrl).toBe(
			'https://console.corp.internal',
		);
		const found = problems(workerConfig, {
			...validProduction.worker,
			VRATA_PUBLIC_CONSOLE_URL: undefined,
		});
		expect(found.map((problem) => problem.variable)).toEqual(['VRATA_PUBLIC_CONSOLE_URL']);
	});

	it('builds e-mail links only from VRATA_PUBLIC_AUTH_URL, which is required', () => {
		expect(load(workerConfig, validProduction.worker).publicAuthUrl).toBe(
			'https://auth.corp.internal',
		);
		const found = problems(workerConfig, {
			...validProduction.worker,
			VRATA_PUBLIC_AUTH_URL: undefined,
		});
		expect(found.map((problem) => problem.variable)).toEqual(['VRATA_PUBLIC_AUTH_URL']);
	});

	it('SEC-DATA-04: refuses the example sender in production', () => {
		const found = problems(workerConfig, {
			...validProduction.worker,
			VRATA_MAIL_FROM: 'Vrata Dev <no-reply@example.test>',
		});
		expect(found.map((problem) => problem.variable)).toEqual(['VRATA_MAIL_FROM']);
	});
});

describe('publicConfig (@vrata/config/public)', () => {
	it('defines no secret fields, so frontends cannot receive secrets through it', () => {
		for (const field of Object.values(publicConfig.fields)) {
			expect(field.source).toBe('inline');
		}
	});

	it('loads the public URLs', () => {
		const config = load(publicConfig, {
			VRATA_ENV: 'production',
			VRATA_PUBLIC_AUTH_URL: 'https://auth.corp.internal',
			VRATA_PUBLIC_CONSOLE_URL: 'https://console.corp.internal',
		});
		expect(config.publicConsoleUrl).toBe('https://console.corp.internal');
		expect(config.publicDemoUrl).toBeUndefined();
	});
});

describe('loginConfig', () => {
	it('loads, and has no secret fields (ADR-0013)', () => {
		expect(
			load(loginConfig, {
				VRATA_ENV: 'production',
				VRATA_PUBLIC_AUTH_URL: 'https://auth.corp.internal',
				VRATA_PUBLIC_CONSOLE_URL: 'https://console.corp.internal',
				VRATA_IDP_INTERNAL_URL: 'http://idp:3010',
			}).idpInternalUrl,
		).toBe('http://idp:3010');
		for (const field of Object.values(loginConfig.fields)) expect(field.source).toBe('inline');
	});
});

describe('legalConfig', () => {
	const problemsOf = (env: Environment) => {
		const result = loadConfig(legalConfig, {
			env: { VRATA_ENV: 'production', ...env },
			readFile: () => '',
		});
		return result.ok ? [] : result.problems.map(({ variable }) => variable);
	};

	it('SEC-WEB-05: has no secret fields, as everybody can read what it says', () => {
		for (const field of Object.values(legalConfig.fields)) expect(field.source).toBe('inline');
	});

	it('has pages of its own only when told so', () => {
		expect(load(legalConfig, { VRATA_ENV: 'production' })).toEqual({});
		const url = 'https://corp.internal/privacy';
		expect(load(legalConfig, { VRATA_ENV: 'production', VRATA_PRIVACY_URL: url })).toEqual({
			privacyUrl: url,
		});
	});

	it.each(['http://corp.internal/terms', 'data:text/html,terms', 'https://a:b@corp.internal/'])(
		'takes no %s as the page of the terms',
		(url) => {
			expect(problemsOf({ VRATA_TERMS_URL: url })).toEqual(['VRATA_TERMS_URL']);
		},
	);
});

describe('consoleConfig', () => {
	const valid: Environment = {
		...common,
		VRATA_PUBLIC_CONSOLE_URL: 'https://console.corp.internal',
		VRATA_ADMIN_API_URL: 'http://admin-api:3001',
		VRATA_CONSOLE_CLIENT_SECRET_FILE: '/run/secrets/client',
		VRATA_CONSOLE_SESSION_KEY_FILE: '/run/secrets/session_key',
	};

	it('signs in at the system realm and prints no secret', () => {
		const config = load(consoleConfig, valid);
		expect(config.issuer).toBe('https://auth.corp.internal/realms/system');
		expect(config.clientId).toBe('console');
		expect(JSON.stringify(config)).not.toContain('fake-');
	});

	it('takes a list of session keys, newest first, so that one can be replaced', () => {
		const file = '/run/secrets/rotated_keys';
		const config = load(consoleConfig, { ...valid, VRATA_CONSOLE_SESSION_KEY_FILE: file });
		const [newest, oldest] = config.sessionKeys.map((key) => atob(key.reveal()));
		expect(newest).toContain('new');
		expect(oldest).toContain('old');
	});

	it.each([
		'/run/secrets/short_key',
		'/run/secrets/zero_key',
		'/run/secrets/half_rotated_keys',
		'/run/secrets/client',
	])('SEC-DATA-04: refuses %s as the session key', (file) => {
		const found = problems(consoleConfig, { ...valid, VRATA_CONSOLE_SESSION_KEY_FILE: file });
		expect(found.map((problem) => problem.variable)).toEqual([
			'VRATA_CONSOLE_SESSION_KEY_FILE',
		]);
	});
});

describe('demoRpConfig', () => {
	const development: Environment = {
		VRATA_ENV: 'development',
		VRATA_PUBLIC_AUTH_URL: 'https://auth.localhost',
		VRATA_PUBLIC_DEMO_URL: 'https://demo.localhost',
		VRATA_DEMO_CLIENT_SECRET_FILE: '/run/secrets/client',
	};

	it('loads in development', () => {
		expect(load(demoRpConfig, development).issuer).toBe(
			'https://auth.localhost/realms/default',
		);
	});

	it('never runs in production', () => {
		const found = problems(demoRpConfig, {
			...development,
			VRATA_ENV: 'production',
			VRATA_PUBLIC_AUTH_URL: 'https://auth.corp.internal',
			VRATA_PUBLIC_DEMO_URL: 'https://demo.corp.internal',
		});
		expect(found.map((problem) => problem.variable)).toEqual(['VRATA_ENV']);
	});
});

/** Finds the repository root (where pnpm-workspace.yaml lives) from the working directory. */
function repositoryRoot(): string {
	let dir = process.cwd();
	while (!existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
		const parent = path.dirname(dir);
		if (parent === dir) throw new Error('repository root not found');
		dir = parent;
	}
	return dir;
}

function parseEnvFile(content: string): Map<string, string> {
	const entries = new Map<string, string>();
	for (const line of content.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (trimmed === '' || trimmed.startsWith('#')) continue;
		const equals = trimmed.indexOf('=');
		if (equals <= 0) continue;
		const key = trimmed.slice(0, equals).trim();
		const value = trimmed
			.slice(equals + 1)
			.trim()
			.replace(/^(['"])(.*)\1$/, '$2');
		entries.set(key, value);
	}
	return entries;
}

/**
 * Settings whose example value may legitimately stay the same in production: internal
 * infrastructure (ports, host names on the private network, log level, proxy range). None of
 * them is a secret or a public-facing name. Every other example value must be refused; adding a
 * name here needs a reason.
 */
const SAFE_IN_PRODUCTION = new Map<string, string>([
	['LOG_LEVEL', 'a log level, not a secret or a name'],
	['VRATA_DATABASE_HOST', 'private network host name'],
	['VRATA_DATABASE_PORT', 'standard port'],
	['VRATA_VALKEY_URL', 'private network URL without credentials (credentials are refused)'],
	['VRATA_VALKEY_USER', 'ACL user name, not a secret'],
	['VRATA_TRUSTED_PROXY_CIDRS', 'private proxy range; ranges broader than /8 are refused'],
	[
		'VRATA_CONSOLE_REGISTRATION',
		'a choice of the operator (ADR-0024); new accounts have no rights',
	],
]);

describe('.env.example stays refused in production', () => {
	const example = parseEnvFile(readFileSync(path.join(repositoryRoot(), '.env.example'), 'utf8'));
	const services = [
		{
			fields: idpConfig.fields,
			run: (env: Environment) => problems(idpConfig, env),
			valid: validProduction.idp,
		},
		{
			fields: adminApiConfig.fields,
			run: (env: Environment) => problems(adminApiConfig, env),
			valid: validProduction.adminApi,
		},
		{
			fields: workerConfig.fields,
			run: (env: Environment) => problems(workerConfig, env),
			valid: validProduction.worker,
		},
	];

	it('SEC-DATA-04: every example value of a secret or public setting is refused in production', () => {
		const accepted = new Set<string>();
		for (const service of services) {
			const fields: Readonly<Record<string, unknown>> = service.fields;
			for (const [key, value] of example) {
				// X_FILE of a secret points at a development file; the secret rules are tested above.
				if (value === '' || !(key in fields) || SAFE_IN_PRODUCTION.has(key)) continue;
				const found = service.run({ ...service.valid, [key]: value });
				if (!found.some((problem) => problem.variable === key)) accepted.add(key);
			}
		}
		// Names only, never values (SEC-DATA-03).
		expect([...accepted].sort()).toEqual([]);
	});
});

describe('recoverAdminConfig', () => {
	it('builds the link only from VRATA_PUBLIC_AUTH_URL', () => {
		expect(load(recoverAdminConfig, common).publicAuthUrl).toBe('https://auth.corp.internal');
		const without = { ...common, VRATA_PUBLIC_AUTH_URL: undefined };
		expect(problems(recoverAdminConfig, without).map((problem) => problem.variable)).toEqual([
			'VRATA_PUBLIC_AUTH_URL',
		]);
	});
});

describe('rewrapConfig', () => {
	it('needs the database and the KEK file, also in production', () => {
		const { kekFile } = load(rewrapConfig, { ...common, VRATA_KEK_FILE: '/run/secrets/kek' });
		expect(kekFile).toBe('/run/secrets/kek');
		expect(problems(rewrapConfig, common).map((problem) => problem.variable)).toEqual([
			'VRATA_KEK_FILE',
		]);
	});
});

describe('consoleClientConfig', () => {
	const env = {
		...common,
		VRATA_KEK_FILE: '/run/secrets/kek',
		VRATA_PUBLIC_CONSOLE_URL: 'https://console.corp.internal',
		VRATA_CONSOLE_CLIENT_SECRET_FILE: '/run/secrets/client',
	};

	it('loads in production, without showing the secret', () => {
		const config = load(consoleClientConfig, env);
		expect(config).toMatchObject({
			kekFile: '/run/secrets/kek',
			publicConsoleUrl: 'https://console.corp.internal',
		});
		expect(JSON.stringify(config)).not.toContain('fake-');
	});

	it('SEC-DATA-04: needs every value, and the secret from a file', () => {
		expect(problems(consoleClientConfig, common).map(({ variable }) => variable)).toEqual([
			'VRATA_KEK_FILE',
			'VRATA_PUBLIC_CONSOLE_URL',
			'VRATA_CONSOLE_CLIENT_SECRET (or VRATA_CONSOLE_CLIENT_SECRET_FILE)',
		]);
		const plain = {
			...env,
			VRATA_CONSOLE_CLIENT_SECRET_FILE: undefined,
			VRATA_CONSOLE_CLIENT_SECRET: fakeSecret('plain'),
		};
		expect(problems(consoleClientConfig, plain)).toHaveLength(1);
	});
});

describe('seedConfig', () => {
	const env = {
		VRATA_ENV: 'development',
		VRATA_DATABASE_HOST: '127.0.0.1',
		VRATA_DATABASE_NAME: 'vrata',
		VRATA_DATABASE_USER: 'vrata_owner',
		VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/pg',
		VRATA_KEK_FILE: '.secrets/kek',
		VRATA_PUBLIC_CONSOLE_URL: 'https://console.localhost',
		VRATA_PUBLIC_DEMO_URL: 'https://demo.localhost',
		VRATA_CONSOLE_CLIENT_SECRET: fakeSecret('console'),
		VRATA_DEMO_CLIENT_SECRET: fakeSecret('demo'),
	};

	it('loads a development configuration', () => {
		const config = load(seedConfig, env);
		expect(config).toMatchObject({ publicDemoUrl: 'https://demo.localhost' });
		expect(JSON.stringify(config)).not.toContain('fake-');
	});

	it('SEC-DATA-04: refuses production, also with values that would be valid there', () => {
		const production = {
			...env,
			VRATA_ENV: 'production',
			VRATA_KEK_FILE: '/run/secrets/kek',
			VRATA_PUBLIC_CONSOLE_URL: 'https://console.corp.internal',
			VRATA_PUBLIC_DEMO_URL: 'https://demo.corp.internal',
			VRATA_CONSOLE_CLIENT_SECRET: undefined,
			VRATA_CONSOLE_CLIENT_SECRET_FILE: '/run/secrets/valkey',
			VRATA_DEMO_CLIENT_SECRET: undefined,
			VRATA_DEMO_CLIENT_SECRET_FILE: '/run/secrets/valkey',
		};
		expect(problems(seedConfig, production).map((problem) => problem.variable)).toEqual([
			'VRATA_ENV',
		]);
		expect(problems(seedConfig, { ...production, VRATA_ENV: undefined })).not.toEqual([]);
	});
});
