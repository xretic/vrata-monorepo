// SPDX-License-Identifier: Apache-2.0
// Applies the real init script and the real migrations to PGlite (PostgreSQL compiled to WASM,
// in-process, no Docker) and checks the schema and every grant. PGlite runs a newer PostgreSQL
// major than production (18); `pnpm test:system` runs the same files on PostgreSQL 18.

import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/run-migrations.js';
import * as schema from '../src/schema/index.js';
import {
	APP_ROLES as ROLES,
	createTestDatabase,
	type AppRole as Role,
	type TestDatabase,
} from './pglite.js';

const PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const;

let t: TestDatabase;
const as = <T>(role: Role | 'vrata_owner', work: () => Promise<T>) => t.as(role, work);
let db: TestDatabase['pg'];
const scalar = <T>(query: string, params: unknown[] = []) => t.scalar<T>(query, params);

async function attempt(role: Role, statement: string): Promise<'ok' | 'denied'> {
	return as(role, async () => {
		try {
			await db.exec(`BEGIN; ${statement}; ROLLBACK;`);
			return 'ok';
		} catch (error: unknown) {
			await db.exec('ROLLBACK');
			if (error instanceof Error && /^(permission denied|must be owner)/.test(error.message))
				return 'denied';
			throw error;
		}
	});
}

/** Table privileges of a role as `SELECT,INSERT…` (table-wide grants only). */
async function tablePrivileges(role: Role, table: string): Promise<string> {
	const granted: string[] = [];
	for (const privilege of PRIVILEGES) {
		if (
			await scalar<boolean>('select has_table_privilege($1, $2, $3) as value', [
				role,
				`vrata.${table}`,
				privilege,
			])
		) {
			granted.push(privilege);
		}
	}
	return granted.join(',');
}

async function columnPrivilege(
	role: Role,
	table: string,
	column: string,
	privilege: string,
): Promise<boolean> {
	return scalar<boolean>('select has_column_privilege($1, $2, $3, $4) as value', [
		role,
		`vrata.${table}`,
		column,
		privilege,
	]);
}

beforeAll(async () => {
	t = await createTestDatabase();
	db = t.pg;
	// Fixtures, inserted by the owner.
	await db.exec(`
    SET search_path = vrata;
    INSERT INTO realms (id, slug, display_name) VALUES
      ('00000000-0000-7000-8000-000000000001', 'system', 'System'),
      ('00000000-0000-7000-8000-000000000002', 'default', 'Default');
    INSERT INTO users (id, realm_id, email) VALUES
      ('00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-000000000001', 'admin@example.test'),
      ('00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-000000000002', 'user@example.test');
    INSERT INTO roles (id, realm_id, name) VALUES
      ('00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000000001', 'owner');
    INSERT INTO audit_events (realm_id, actor_type, action, outcome, hash) VALUES
      ('00000000-0000-7000-8000-000000000001', 'system', 'test.seed', 'success', decode(repeat('00', 32), 'hex'));
    RESET search_path;
  `);
}, 60_000);

afterAll(async () => {
	await db.close();
});

describe('migration', () => {
	it('can run again: a second migrate job finds nothing to do', async () => {
		const applied = () =>
			scalar<number>('select count(*)::int as value from vrata.__drizzle_migrations');
		const before = await applied();
		const orm = drizzle({ client: db });
		await as('vrata_owner', () => runMigrations(orm, (options) => migrate(orm, options)));
		expect(await applied()).toBe(before);
		expect(
			await scalar<number>(
				`select count(*)::int as value from pg_locks where locktype = 'advisory'`,
			),
		).toBe(0);
	});

	it('creates every table in the vrata schema, none in public', async () => {
		const tables = await db.query<{ table_name: string; table_schema: string }>(
			`select table_schema, table_name from information_schema.tables
       where table_schema in ('vrata', 'public') and table_type = 'BASE TABLE' order by 1, 2`,
		);
		expect(tables.rows).toEqual(
			[
				'__drizzle_migrations',
				'audit_events',
				'domain_events',
				'email_tokens',
				'member_roles',
				'mfa_failures',
				'oidc_clients',
				'oidc_payloads',
				'password_credentials',
				'realm_invitations',
				'realm_members',
				'realms',
				'roles',
				'signing_keys',
				'totp_credentials',
				'user_roles',
				'users',
			].map((table_name) => ({ table_schema: 'vrata', table_name })),
		);
	});

	it('leaves every table owned by vrata_owner', async () => {
		const owners = await db.query<{ tableowner: string }>(
			`select distinct tableowner from pg_tables where schemaname = 'vrata'`,
		);
		expect(owners.rows).toEqual([{ tableowner: 'vrata_owner' }]);
	});
});

describe('0013_realm_on_credentials', () => {
	it('gives existing rows the realm of their user', async () => {
		const old = await createTestDatabase({ before: '0013_realm_on_credentials' });
		try {
			await old.pg.exec(`
        SET search_path = vrata;
        INSERT INTO realms (slug, display_name) VALUES ('one', 'One'), ('two', 'Two');
        INSERT INTO users (realm_id, email) SELECT id, 'ada@example.test' FROM realms;
        INSERT INTO password_credentials (user_id, hash) SELECT id, '$argon2id$x' FROM users;
        INSERT INTO totp_credentials (user_id, secret_enc) SELECT id, '\\x00' FROM users;
        INSERT INTO mfa_failures (user_id, window_started_at) SELECT id, now() FROM users;
        INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at)
          SELECT id, 'verify_email', sha256(id::text::bytea), now() FROM users;
        RESET search_path;`);
			await old.migrateRest();
			for (const table of [
				'password_credentials',
				'totp_credentials',
				'mfa_failures',
				'email_tokens',
			]) {
				const right = await old.scalar<number>(
					`select count(*)::int as value from vrata.${table} c
             join vrata.users u on u.id = c.user_id and u.realm_id = c.realm_id`,
				);
				expect([table, right]).toEqual([table, 2]);
			}
		} finally {
			await old.close();
		}
	}, 60_000);
});

describe('0022_organization_roles', () => {
	it('turns the roles that members and invitations had into rows', async () => {
		const old = await createTestDatabase({ before: '0022_organization_roles' });
		try {
			await old.pg.exec(`
        SET search_path = vrata;
        INSERT INTO realms (slug, display_name) VALUES ('system', 'System'), ('acme', 'Acme'), ('beta', 'Beta');
        INSERT INTO users (realm_id, email)
          SELECT id, name || '@example.test' FROM realms, unnest(array['owner', 'admin', 'viewer']) name
           WHERE slug = 'system';
        INSERT INTO realm_members (realm_id, user_id, role)
          SELECT r.id, u.id, split_part(u.email::text, '@', 1) FROM realms r, users u WHERE r.slug <> 'system';
        INSERT INTO realm_invitations (realm_id, email, role, expires_at)
          SELECT id, 'new@example.test', 'admin', now() FROM realms WHERE slug = 'acme';
        RESET search_path;`);
			await old.migrateRest();
			const { rows } = await old.pg.query(
				`select r.slug, split_part(u.email::text, '@', 1) as was, o.name, o.is_owner
           from vrata.member_roles m
           join vrata.realms r on r.id = m.realm_id
           join vrata.users u on u.id = m.user_id
           join vrata.roles o on o.id = m.role_id and o.realm_id = m.realm_id
          order by 1, 2`,
			);
			const each = [
				{ was: 'admin', name: 'Administrator', is_owner: false },
				{ was: 'owner', name: 'Owner', is_owner: true },
				{ was: 'viewer', name: 'Viewer', is_owner: false },
			];
			expect(rows).toEqual(
				['acme', 'beta'].flatMap((slug) => each.map((row) => ({ slug, ...row }))),
			);
			// Nobody can set passwords who could not before.
			expect(
				await old.scalar<number>(
					`select count(*)::int as value from vrata.roles where 'manage_credentials' = any (permissions)`,
				),
			).toBe(0);
			expect(
				await old.scalar(
					`select o.name as value from vrata.realm_invitations i join vrata.roles o on o.id = i.role_id`,
				),
			).toBe('Administrator');
			// Operators have theirs by name; that realm gets no others.
			expect(
				await old.scalar<number>(
					`select count(*)::int as value from vrata.roles o join vrata.realms r on r.id = o.realm_id
            where r.slug = 'system'`,
				),
			).toBe(0);
		} finally {
			await old.close();
		}
	}, 60_000);
});

describe('SEC-DATA-02: least-privilege grants', () => {
	// The complete table-level matrix: any change to a grant must change this test.
	const expected: Record<string, Record<Role, string>> = {
		realms: { vrata_idp: 'SELECT', vrata_admin: 'SELECT,INSERT', vrata_worker: 'SELECT' },
		// UPDATE on users is column-level only (see below).
		users: { vrata_idp: 'SELECT,INSERT', vrata_admin: 'SELECT,INSERT', vrata_worker: 'SELECT' },
		password_credentials: {
			vrata_idp: 'SELECT,INSERT,UPDATE',
			vrata_admin: '',
			vrata_worker: '',
		},
		totp_credentials: {
			vrata_idp: 'SELECT,INSERT,UPDATE,DELETE',
			vrata_admin: '',
			vrata_worker: '',
		},
		mfa_failures: {
			vrata_idp: 'SELECT,INSERT,UPDATE,DELETE',
			vrata_admin: '',
			vrata_worker: '',
		},
		email_tokens: {
			vrata_idp: 'SELECT',
			vrata_admin: '',
			vrata_worker: 'SELECT,INSERT,UPDATE,DELETE',
		},
		oidc_clients: { vrata_idp: 'SELECT', vrata_admin: 'SELECT,INSERT', vrata_worker: '' },
		// admin-api reads public columns only (column-level SELECT, see below).
		signing_keys: { vrata_idp: 'SELECT,INSERT', vrata_admin: '', vrata_worker: 'DELETE' },
		oidc_payloads: {
			vrata_idp: 'SELECT,INSERT,UPDATE,DELETE',
			vrata_admin: '',
			vrata_worker: 'DELETE',
		},
		roles: {
			vrata_idp: 'SELECT',
			vrata_admin: 'SELECT,INSERT,UPDATE,DELETE',
			vrata_worker: '',
		},
		user_roles: {
			vrata_idp: 'SELECT',
			vrata_admin: 'SELECT,INSERT,UPDATE,DELETE',
			vrata_worker: '',
		},
		audit_events: { vrata_idp: 'INSERT', vrata_admin: 'SELECT,INSERT', vrata_worker: '' },
		domain_events: {
			vrata_idp: 'INSERT',
			vrata_admin: 'INSERT',
			vrata_worker: 'SELECT,DELETE',
		},
		realm_members: {
			vrata_idp: '',
			vrata_admin: 'SELECT,INSERT,DELETE',
			vrata_worker: '',
		},
		member_roles: {
			vrata_idp: '',
			vrata_admin: 'SELECT,INSERT,DELETE',
			vrata_worker: '',
		},
		realm_invitations: {
			vrata_idp: '',
			vrata_admin: 'SELECT,INSERT',
			vrata_worker: 'SELECT,DELETE',
		},
		__drizzle_migrations: { vrata_idp: '', vrata_admin: '', vrata_worker: '' },
	};

	it.each(Object.entries(expected))(
		'table %s has exactly the documented grants',
		async (table, byRole) => {
			for (const role of ROLES) {
				expect({ role, privileges: await tablePrivileges(role, table) }).toEqual({
					role,
					privileges: byRole[role],
				});
			}
		},
	);

	it('SEC-DATA-02: vrata_idp cannot UPDATE or DELETE audit_events', async () => {
		expect(await attempt('vrata_idp', 'UPDATE audit_events SET action = action')).toBe(
			'denied',
		);
		expect(await attempt('vrata_idp', 'DELETE FROM audit_events')).toBe('denied');
		expect(
			await attempt(
				'vrata_idp',
				`INSERT INTO audit_events (realm_id, actor_type, action, outcome, hash)
         VALUES ('00000000-0000-7000-8000-000000000001', 'system', 'test', 'success', decode(repeat('11', 32), 'hex'))`,
			),
		).toBe('ok');
	});

	it('SEC-DATA-02: no application role can change or remove audit events', async () => {
		for (const role of ROLES) {
			expect(await attempt(role, 'UPDATE audit_events SET outcome = outcome')).toBe('denied');
			expect(await attempt(role, 'DELETE FROM audit_events')).toBe('denied');
			expect(await attempt(role, 'TRUNCATE audit_events')).toBe('denied');
		}
	});

	it('only idp can read or write password hashes', async () => {
		expect(await columnPrivilege('vrata_idp', 'password_credentials', 'hash', 'SELECT')).toBe(
			true,
		);
		expect(await columnPrivilege('vrata_admin', 'password_credentials', 'hash', 'SELECT')).toBe(
			false,
		);
		expect(
			await columnPrivilege('vrata_admin', 'password_credentials', 'must_change', 'UPDATE'),
		).toBe(true);
		expect(await columnPrivilege('vrata_admin', 'password_credentials', 'hash', 'UPDATE')).toBe(
			false,
		);
		expect(
			await columnPrivilege('vrata_worker', 'password_credentials', 'hash', 'SELECT'),
		).toBe(false);
	});

	it('admin-api never reads TOTP seeds', async () => {
		expect(
			await columnPrivilege('vrata_admin', 'totp_credentials', 'secret_enc', 'SELECT'),
		).toBe(false);
		expect(await columnPrivilege('vrata_admin', 'totp_credentials', 'label', 'SELECT')).toBe(
			true,
		);
		expect(await columnPrivilege('vrata_admin', 'totp_credentials', 'realm_id', 'SELECT')).toBe(
			true,
		);
		expect(await columnPrivilege('vrata_admin', 'totp_credentials', 'realm_id', 'UPDATE')).toBe(
			false,
		);
		expect(
			await columnPrivilege('vrata_admin', 'totp_credentials', 'confirmed_at', 'SELECT'),
		).toBe(true);
		expect(
			await columnPrivilege('vrata_admin', 'totp_credentials', 'confirmed_at', 'UPDATE'),
		).toBe(false);
		expect(await columnPrivilege('vrata_worker', 'mfa_failures', 'failures', 'SELECT')).toBe(
			false,
		);
		expect(await attempt('vrata_admin', 'SELECT secret_enc FROM totp_credentials')).toBe(
			'denied',
		);
	});

	it('SEC-DATA-02: admin-api never reads private signing keys and cannot write keys', async () => {
		expect(
			await columnPrivilege('vrata_admin', 'signing_keys', 'private_jwk_enc', 'SELECT'),
		).toBe(false);
		expect(await columnPrivilege('vrata_admin', 'signing_keys', 'public_jwk', 'SELECT')).toBe(
			true,
		);
		expect(await attempt('vrata_admin', 'SELECT private_jwk_enc FROM signing_keys')).toBe(
			'denied',
		);
		expect(await attempt('vrata_admin', `UPDATE signing_keys SET public_jwk = '{}'`)).toBe(
			'denied',
		);
		expect(
			await attempt(
				'vrata_admin',
				`INSERT INTO signing_keys (kid, realm_id, alg, private_jwk_enc, public_jwk, state)
         VALUES ('evil', '00000000-0000-7000-8000-000000000001', 'ES256', '\\x00', '{}', 'active')`,
			),
		).toBe('denied');
	});

	it('SEC-DATA-02: admin-api cannot delete credentials or users', async () => {
		expect(await attempt('vrata_admin', 'DELETE FROM password_credentials')).toBe('denied');
		expect(await attempt('vrata_admin', 'DELETE FROM totp_credentials')).toBe('denied');
		expect(await attempt('vrata_admin', 'DELETE FROM users')).toBe('denied');
	});

	it('SEC-DATA-02: no role moves a row to another realm or renames a realm', async () => {
		for (const role of ROLES) {
			expect(await columnPrivilege(role, 'users', 'realm_id', 'UPDATE')).toBe(false);
			expect(await columnPrivilege(role, 'oidc_clients', 'realm_id', 'UPDATE')).toBe(false);
			// `branding` too: nothing uses it since ADR-0023.
			for (const column of ['slug', 'settings', 'display_name', 'branding', 'updated_at'])
				expect(await columnPrivilege(role, 'realms', column, 'UPDATE')).toBe(false);
		}
		expect(await columnPrivilege('vrata_admin', 'users', 'status', 'UPDATE')).toBe(true);
		expect(await columnPrivilege('vrata_admin', 'users', 'email', 'UPDATE')).toBe(false);
		expect(await columnPrivilege('vrata_idp', 'users', 'last_login_at', 'UPDATE')).toBe(true);
		expect(await columnPrivilege('vrata_idp', 'users', 'email_verified_at', 'UPDATE')).toBe(
			true,
		);
		expect(await columnPrivilege('vrata_idp', 'users', 'email_vouched', 'UPDATE')).toBe(true);
		expect(await columnPrivilege('vrata_idp', 'users', 'status', 'UPDATE')).toBe(false);
		// Set by revoke_user_grants for admin-api, never directly.
		expect(await columnPrivilege('vrata_idp', 'users', 'sessions_revoked_at', 'UPDATE')).toBe(
			true,
		);
		expect(await columnPrivilege('vrata_admin', 'users', 'sessions_revoked_at', 'UPDATE')).toBe(
			false,
		);
		expect(await columnPrivilege('vrata_admin', 'oidc_clients', 'metadata', 'UPDATE')).toBe(
			true,
		);
		expect(await columnPrivilege('vrata_admin', 'oidc_clients', 'first_party', 'UPDATE')).toBe(
			false,
		);
		expect(await attempt('vrata_admin', 'DELETE FROM oidc_clients')).toBe('denied');
	});

	it('SEC-API-02: only admin-api turns the headless API on, and never for a public client', async () => {
		expect(await columnPrivilege('vrata_admin', 'oidc_clients', 'headless', 'UPDATE')).toBe(
			true,
		);
		for (const role of ['vrata_idp', 'vrata_worker'] as const) {
			expect(await columnPrivilege(role, 'oidc_clients', 'headless', 'UPDATE')).toBe(false);
		}
		const realm = await t.scalar<string>(
			`insert into vrata.realms (slug, display_name) values ('headless', 'H') returning id as value`,
		);
		const insert = (id: string, columns: string, values: string) =>
			t.pg.query(
				`insert into vrata.oidc_clients (id, realm_id, metadata${columns}) values ($1, $2, '{}'${values})`,
				[id, realm],
			);
		await insert('headless-default', '', '');
		expect(
			await t.scalar(
				`select headless as value from vrata.oidc_clients where id = 'headless-default'`,
			),
		).toBe(false);
		await expect(insert('headless-public', ', headless', ', true')).rejects.toThrow(
			'oidc_clients_headless_confidential',
		);
	});

	it('SEC-API-06: only admin-api sets the pages for links; the worker reads them and no secret', async () => {
		for (const column of ['verify_email_uri', 'reset_password_uri']) {
			expect(await columnPrivilege('vrata_admin', 'oidc_clients', column, 'UPDATE')).toBe(
				true,
			);
			for (const role of ['vrata_idp', 'vrata_worker'] as const)
				expect(await columnPrivilege(role, 'oidc_clients', column, 'UPDATE')).toBe(false);
			expect(await columnPrivilege('vrata_worker', 'oidc_clients', column, 'SELECT')).toBe(
				true,
			);
		}
		for (const column of ['secret_enc', 'metadata'])
			expect(await columnPrivilege('vrata_worker', 'oidc_clients', column, 'SELECT')).toBe(
				false,
			);
		const realm = await t.scalar<string>(
			`insert into vrata.realms (slug, display_name) values ('links', 'L') returning id as value`,
		);
		for (const column of ['verify_email_uri', 'reset_password_uri']) {
			const insert = (id: string, uri: string) =>
				t.pg.query(
					`insert into vrata.oidc_clients (id, realm_id, metadata, ${column}) values ($1, $2, '{}', $3)`,
					[id, realm, uri],
				);
			await insert(`links-${column}`, 'https://site.example.test/page?x=1');
			for (const uri of [
				'http://site.example.test/',
				'https:///x',
				'https://site.example.test@evil.example/',
				'https://site.example.test/a\nb',
				'https://site.example.test/#x',
				'/x',
				'',
			])
				await expect(insert('links-wrong', uri)).rejects.toThrow(
					`oidc_clients_${column}_https`,
				);
		}
	});

	it('SEC-ORG-01: admin-api changes the role of a member and nothing else in the row', async () => {
		for (const [table, allowed] of [
			['realm_members', ['role']],
			['realm_invitations', ['status']],
		] as const) {
			for (const column of ['realm_id', 'role', 'status', 'user_id', 'email', 'expires_at']) {
				const exists = await scalar<boolean>(
					`select exists (select 1 from information_schema.columns
             where table_schema = 'vrata' and table_name = $1 and column_name = $2) as value`,
					[table, column],
				);
				if (!exists) continue;
				expect({
					table,
					column,
					update: await columnPrivilege('vrata_admin', table, column, 'UPDATE'),
				}).toEqual({ table, column, update: allowed.some((name) => name === column) });
			}
		}
	});

	it('idp redeems e-mail tokens but cannot mint them (ADR-0017)', async () => {
		expect(await columnPrivilege('vrata_idp', 'email_tokens', 'used_at', 'UPDATE')).toBe(true);
		expect(await columnPrivilege('vrata_idp', 'email_tokens', 'expires_at', 'UPDATE')).toBe(
			false,
		);
		expect(
			await attempt(
				'vrata_idp',
				`INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at)
         VALUES ('00000000-0000-7000-8000-0000000000a2', 'reset_password', decode(repeat('22', 32), 'hex'), now())`,
			),
		).toBe('denied');
	});

	it('worker purges expired oidc_payloads without reading their contents', async () => {
		expect(await columnPrivilege('vrata_worker', 'oidc_payloads', 'expires_at', 'SELECT')).toBe(
			true,
		);
		expect(
			await columnPrivilege('vrata_worker', 'oidc_payloads', 'payload_enc', 'SELECT'),
		).toBe(false);
		expect(await columnPrivilege('vrata_worker', 'oidc_payloads', 'account_id', 'SELECT')).toBe(
			false,
		);
		expect(
			await attempt('vrata_worker', 'DELETE FROM oidc_payloads WHERE expires_at < now()'),
		).toBe('ok');
	});

	it('no application role can create objects or change the schema', async () => {
		for (const role of ROLES) {
			expect(
				await scalar<boolean>(
					`select has_schema_privilege($1, 'vrata', 'CREATE') as value`,
					[role],
				),
			).toBe(false);
			expect(await attempt(role, 'CREATE TABLE vrata.evil (x int)')).toBe('denied');
			expect(await attempt(role, 'ALTER TABLE vrata.users ADD COLUMN x int')).toBe('denied');
		}
	});
});

describe('constraints', () => {
	async function fails(statement: string): Promise<string> {
		await db.exec('SET search_path = vrata');
		try {
			await db.exec(`BEGIN; ${statement}; ROLLBACK;`);
			return 'accepted';
		} catch (error: unknown) {
			await db.exec('ROLLBACK');
			return error instanceof Error ? error.message : String(error);
		} finally {
			await db.exec('RESET search_path');
		}
	}

	it('makes e-mail unique per realm, case-insensitively', async () => {
		expect(
			await fails(
				`INSERT INTO users (realm_id, email) VALUES ('00000000-0000-7000-8000-000000000001', 'ADMIN@Example.TEST')`,
			),
		).toMatch(/users_realm_email_key/);
		expect(
			await fails(
				`INSERT INTO users (realm_id, email) VALUES ('00000000-0000-7000-8000-000000000002', 'admin@example.test')`,
			),
		).toBe('accepted');
	});

	it('refuses giving a user a role from another realm', async () => {
		expect(
			await fails(
				`INSERT INTO user_roles (realm_id, user_id, role_id) VALUES
         ('00000000-0000-7000-8000-000000000002', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000b1')`,
			),
		).toMatch(/user_roles_role_fk/);
		expect(
			await fails(
				`INSERT INTO user_roles (realm_id, user_id, role_id) VALUES
         ('00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000b1')`,
			),
		).toMatch(/user_roles_user_fk/);
		expect(
			await fails(
				`INSERT INTO user_roles (realm_id, user_id, role_id) VALUES
         ('00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-0000000000b1')`,
			),
		).toBe('accepted');
	});

	it('ADR-0010: whatever belongs to a user is bound to the realm of that user', async () => {
		// Every table that names a user, except the append-only log, whose rows outlive the user.
		const tables = await db.query<{ name: string; bound: boolean }>(
			`select c.table_name as name, exists (
         select 1 from pg_constraint k
          where k.contype = 'f'
            and k.conrelid = format('vrata.%I', c.table_name)::regclass
            and pg_get_constraintdef(k.oid) like
              'FOREIGN KEY (realm_id, user_id) REFERENCES vrata.users(realm_id, id) ON DELETE CASCADE%'
       ) as bound
       from information_schema.columns c
      where c.table_schema = 'vrata' and c.column_name = 'user_id' order by 1`,
		);
		expect(tables.rows).toEqual(
			[
				'email_tokens',
				'member_roles',
				'mfa_failures',
				'password_credentials',
				'realm_members',
				'totp_credentials',
				'user_roles',
				// ADR-0024: joins people of `system` to another realm on purpose. A trigger keeps everybody else
				// out (SEC-ORG-01 in members.test.ts). `member_roles` points to a row of it.
			].map((name) => ({ name, bound: !['realm_members', 'member_roles'].includes(name) })),
		);
	});

	it.each([
		['password_credentials', 'hash', `'$argon2id$x'`],
		['totp_credentials', 'secret_enc', `'\\x00'`],
		['mfa_failures', 'window_started_at', 'now()'],
		['email_tokens', 'purpose, token_hash, expires_at', `'verify_email', sha256('x'), now()`],
	])('ADR-0010: %s refuses a user of another realm', async (table, columns, values) => {
		const insert = (realm: string) =>
			fails(`INSERT INTO ${table} (realm_id, user_id, ${columns}) VALUES
        ('00000000-0000-7000-8000-00000000000${realm}', '00000000-0000-7000-8000-0000000000a1', ${values})`);
		expect(await insert('2')).toMatch(new RegExp(`${table}_user_fk`));
		expect(await insert('1')).toBe('accepted');
	});

	it('allows one active signing key per realm and algorithm', async () => {
		const key = (kid: string, state: string) =>
			`INSERT INTO signing_keys (kid, realm_id, alg, private_jwk_enc, public_jwk, state)
       VALUES ('${kid}', '00000000-0000-7000-8000-000000000001', 'ES256', '\\x00', '{}', '${state}')`;
		expect(await fails(`${key('k1', 'active')}; ${key('k2', 'active')}`)).toMatch(
			/signing_keys_one_active/,
		);
		expect(
			await fails(`${key('k1', 'active')}; ${key('k2', 'next')}; ${key('k3', 'retired')}`),
		).toBe('accepted');
		expect(await fails(key('k1', 'disabled'))).toMatch(/signing_keys_state_valid/);
	});

	it.each([
		[`INSERT INTO realms (slug, display_name) VALUES ('Bad_Slug', 'x')`, /realms_slug_format/],
		[`INSERT INTO realms (slug, display_name) VALUES ('a', 'x')`, /realms_slug_format/],
		[
			`INSERT INTO password_credentials (realm_id, user_id, hash) VALUES ('00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-0000000000a1', 'plaintext')`,
			/password_credentials_hash_phc/,
		],
		[
			`INSERT INTO email_tokens (realm_id, user_id, purpose, token_hash, expires_at)
       VALUES ('00000000-0000-7000-8000-000000000001', '00000000-0000-7000-8000-0000000000a1', 'verify_email', '\\x00', now())`,
			/email_tokens_hash_length/,
		],
		[
			`INSERT INTO audit_events (id, realm_id, actor_type, action, outcome, hash)
       VALUES (999, '00000000-0000-7000-8000-000000000001', 'system', 'x', 'success', decode(repeat('00', 32), 'hex'))`,
			/non-DEFAULT value into column "id"/,
		],
		[`UPDATE users SET status = 'deleted'`, /users_status_valid/],
	])('rejects %s', async (statement, error) => {
		expect(await fails(statement)).toMatch(error);
	});
});

describe('Drizzle schema matches the migrated database', () => {
	it('reads and writes through the typed schema, including bytea and citext', async () => {
		const orm = drizzle({ client: db, schema });
		const hash = new Uint8Array(32).fill(7);
		await as('vrata_owner', async () => {
			const [realm] = await orm
				.insert(schema.realms)
				.values({ slug: 'drizzle-check', displayName: 'Drizzle' })
				.returning();
			expect(realm?.id).toMatch(/^[0-9a-f-]{36}$/);
			if (realm === undefined) return;
			const [user] = await orm
				.insert(schema.users)
				.values({ realmId: realm.id, email: 'Mixed@Example.TEST' })
				.returning();
			expect(user?.status).toBe('active');
			const [event] = await orm
				.insert(schema.auditEvents)
				.values({
					realmId: realm.id,
					actorType: 'system',
					action: 'check',
					outcome: 'success',
					hash,
				})
				.returning();
			// The trigger computes the chain: the supplied hash is ignored.
			expect(event?.chainSeq).toBe(1n);
			expect(event?.prevHash).toBeNull();
			expect(event?.hash).toHaveLength(32);
			expect(event?.hash).not.toEqual(hash);
			expect(typeof event?.id).toBe('bigint');
			const found = await orm
				.select({ email: schema.users.email })
				.from(schema.users)
				.where(eq(schema.users.email, 'mixed@example.test'));
			expect(found).toEqual([{ email: 'Mixed@Example.TEST' }]);
		});
	});
});
