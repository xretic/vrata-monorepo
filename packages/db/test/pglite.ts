// SPDX-License-Identifier: Apache-2.0
// A fresh database for one test file: PGlite (PostgreSQL compiled to WASM, in-process, no Docker)
// with the SQL block of infra/postgres/init/10-roles.sh (roles made NOLOGIN) and every migration
// applied as vrata_owner, exactly like the migrate job. PGlite runs a newer PostgreSQL major than
// production (18); `pnpm test:integration` uses PostgreSQL 18.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Database } from '../src/repositories/audit.js';
import { runMigrations } from '../src/run-migrations.js';

export const APP_ROLES = ['vrata_idp', 'vrata_admin', 'vrata_worker'] as const;
export type AppRole = (typeof APP_ROLES)[number];
type DbRole = AppRole | 'vrata_owner';

export interface TestDatabase {
	readonly pg: PGlite;
	/** Drizzle over the same connection: queries run as whatever role is current. */
	readonly db: Database;
	/** Runs `work` as `role` with search_path `vrata`, like a service connection. */
	as<T>(role: DbRole, work: () => Promise<T>): Promise<T>;
	scalar<T>(query: string, params?: unknown[]): Promise<T>;
	/** Applies what `before` left out. */
	migrateRest(): Promise<void>;
	close(): Promise<void>;
}

function initSql(database: string): string {
	const script = readFileSync(
		new URL('../../../infra/postgres/init/10-roles.sh', import.meta.url),
		'utf8',
	);
	const match = /<<'SQL'\n([\s\S]*?)\nSQL\n/.exec(script);
	if (match?.[1] === undefined) throw new Error('init script: SQL block not found');
	return match[1]
		.replaceAll(/LOGIN PASSWORD :'\w+'/g, 'NOLOGIN')
		.replaceAll(':"dbname"', `"${database}"`);
}

/** Runs `work` with a copy of the migrations that ends before the one named `tag`. */
async function withMigrationsBefore(
	folder: string,
	tag: string,
	work: (folder: string) => Promise<void>,
): Promise<void> {
	const copy = mkdtempSync(path.join(tmpdir(), 'vrata-migrations-'));
	try {
		cpSync(folder, copy, { recursive: true });
		const file = path.join(copy, 'meta', '_journal.json');
		const journal = JSON.parse(readFileSync(file, 'utf8')) as { entries: { tag: string }[] };
		const end = journal.entries.findIndex((entry) => entry.tag === tag);
		if (end < 0) throw new Error(`no migration ${tag}`);
		writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, end) }));
		await work(copy);
	} finally {
		rmSync(copy, { recursive: true });
	}
}

export async function createTestDatabase(
	options: {
		/** Stop before this migration, to test what it does to existing rows. */
		readonly before?: string;
	} = {},
): Promise<TestDatabase> {
	const pg = await PGlite.create({ extensions: { citext } });

	async function scalar<T>(query: string, params: unknown[] = []): Promise<T> {
		const result = await pg.query<{ value: T }>(query, params);
		const row = result.rows[0];
		if (row === undefined) throw new Error(`no row: ${query}`);
		return row.value;
	}

	async function as<T>(role: DbRole, work: () => Promise<T>): Promise<T> {
		await pg.exec(`SET ROLE ${role}; SET search_path = vrata;`);
		try {
			return await work();
		} finally {
			await pg.exec('RESET ROLE; RESET search_path;');
		}
	}

	await pg.exec(initSql(await scalar<string>('select current_database() as value')));
	const db = drizzle({ client: pg });
	const { before } = options;
	const migrateRest = () =>
		as('vrata_owner', () => runMigrations(db, (config) => migrate(db, config)));
	if (before === undefined) await migrateRest();
	else {
		await as('vrata_owner', () =>
			runMigrations(db, (config) =>
				withMigrationsBefore(config.migrationsFolder, before, (migrationsFolder) =>
					migrate(db, { ...config, migrationsFolder }),
				),
			),
		);
	}
	return { pg, db, as, scalar, migrateRest, close: () => pg.close() };
}

/** Gives somebody the role of an owner among the operators. */
export async function makeOperator(t: TestDatabase, userId: string): Promise<void> {
	await t.pg.query(
		`insert into vrata.roles (realm_id, name) select id, 'owner' from vrata.realms where slug = 'system'
     on conflict do nothing`,
	);
	await t.pg.query(
		`insert into vrata.user_roles (realm_id, user_id, role_id)
     select r.realm_id, $1, r.id from vrata.roles r join vrata.realms m on m.id = r.realm_id
      where m.slug = 'system' and r.name = 'owner'`,
		[userId],
	);
}
