#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Integration tests on real PostgreSQL 18 and Valkey (`pnpm test:integration`, and in CI).
//
// Starts both from compose.yaml, with Mailpit for the e-mails, so the init script, the roles and
// the Valkey ACL are the real ones, in a Compose project of its own with new volumes: the development database is not touched.
// Then runs the migrate job twice at once and the `integration/` tests of the packages below.
// Needs Docker, and `docker compose down` first if the development stack is running (ports).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const PROJECT = 'vrata-integration';
const PACKAGES = ['db', 'idp', 'worker'];
/** What `pnpm dev` starts. */
const SERVICES = ['idp', 'admin-api', 'worker'];
const secret = (name) => path.join(root, '.secrets', name);

if (!existsSync(path.join(root, 'compose.yaml'))) {
	console.error('Run this from the repository root.');
	process.exit(1);
}
// Generates what is missing in .secrets/. It reports a missing mkcert as a failure, but TLS
// certificates are not needed here.
if (!existsSync(secret('valkey.acl'))) {
	spawnSync(process.execPath, ['scripts/dev-setup.mjs'], { stdio: 'inherit' });
}

const shared = {
	VRATA_ENV: 'test',
	LOG_LEVEL: 'info',
	VRATA_PUBLIC_AUTH_URL: 'https://auth.example.test',
	VRATA_PUBLIC_CONSOLE_URL: 'https://console.example.test',
	VRATA_CONSOLE_CLIENT_SECRET_FILE: secret('console_client_secret'),
	VRATA_DATABASE_HOST: '127.0.0.1',
	VRATA_DATABASE_PORT: '5432',
	VRATA_DATABASE_NAME: 'vrata',
	VRATA_PG_OWNER_PASSWORD_FILE: secret('pg_owner'),
	VRATA_PG_IDP_PASSWORD_FILE: secret('pg_idp'),
	VRATA_PG_ADMIN_PASSWORD_FILE: secret('pg_admin'),
	VRATA_PG_WORKER_PASSWORD_FILE: secret('pg_worker'),
	VRATA_VALKEY_URL: 'redis://127.0.0.1:6379',
	VRATA_VALKEY_USER: 'vrata',
	VRATA_VALKEY_PASSWORD_FILE: secret('valkey_password'),
	VRATA_KEK_FILE: secret('kek'),
	VRATA_COOKIE_KEYS_FILE: secret('cookie_keys'),
	VRATA_MAILPIT_URL: 'http://127.0.0.1:8025',
	VRATA_MAIL_FROM: 'no-reply@example.test',
};
const as = (role) => ({
	...process.env,
	...shared,
	VRATA_DATABASE_USER: `vrata_${role}`,
	VRATA_DATABASE_PASSWORD_FILE: secret(`pg_${role}`),
});

/** Runs a command to its end; resolves to whether it succeeded. */
function run(command, args, env = process.env) {
	return new Promise((resolve) => {
		const child = spawn(command, args, { stdio: 'inherit', env });
		child.on('error', (error) => {
			console.error(`${command}: ${error.message}`);
			resolve(false);
		});
		child.on('exit', (code) => resolve(code === 0));
	});
}
const compose = (...args) =>
	run('docker', ['compose', '-p', PROJECT, '-f', 'compose.yaml', ...args], {
		...process.env,
		POSTGRES_DB: shared.VRATA_DATABASE_NAME,
		POSTGRES_PORT: shared.VRATA_DATABASE_PORT,
	});
const node = (args, env) => run(process.execPath, args, env);

/** A service as `pnpm dev` runs it: gets its settings, starts, and stops when told to. */
function development(name) {
	return new Promise((resolve) => {
		const child = spawn(process.execPath, ['scripts/dev-run.mjs', name], {
			stdio: ['ignore', 'pipe', 'inherit'],
			env: { ...process.env, ...shared },
		});
		let output = '';
		let started = false;
		const giveUp = setTimeout(() => child.kill('SIGTERM'), 90_000);
		child.stdout.on('data', (chunk) => {
			output += chunk;
			if (started || !output.includes(`"msg":"${name} started"`)) return;
			started = true;
			child.kill('SIGTERM');
		});
		child.on('exit', () => {
			clearTimeout(giveUp);
			console.log(
				started ? `ok    pnpm dev starts ${name}` : `FAIL  pnpm dev: ${name}\n${output}`,
			);
			resolve(started);
		});
	});
}

async function main() {
	if (!(await compose('up', '--detach', '--wait', 'postgres', 'valkey', 'mailpit'))) return false;
	const filters = [...PACKAGES, 'admin-api'].map((name) => `--filter=@vrata/${name}`);
	if (!(await node(['scripts/turbo.mjs', 'run', 'build', ...filters]))) return false;

	// Two migrate jobs at once: one waits for the other (packages/db/src/run-migrations.ts).
	const migrate = () => node(['packages/db/dist/migrate.js'], as('owner'));
	if (!(await Promise.all([migrate(), migrate()])).every(Boolean)) return false;
	// The commands of a developer's first run (docs/contributing/dev-setup.md), the seed twice.
	for (const command of ['migrate', 'seed', 'seed']) {
		// Explicit settings win over a developer's .env, which may point at another database.
		if (!(await node(['scripts/dev-run.mjs', command], { ...process.env, ...shared })))
			return false;
	}

	let ok = (await Promise.all(SERVICES.map(development))).every(Boolean);
	for (const name of PACKAGES) {
		const directory = path.join(root, name === 'db' ? 'packages' : 'apps', name);
		const vitest = path.join(directory, 'node_modules', 'vitest', 'vitest.mjs');
		const args = [
			vitest,
			'run',
			'--root',
			directory,
			'--config',
			'vitest.integration.config.ts',
		];
		ok = (await node(args, as(name === 'db' ? 'owner' : name))) && ok;
	}
	return ok;
}

// Only this project's own containers and volumes.
const clean = () => compose('down', '--volumes', '--remove-orphans');
await clean();
const ok = await main();
if (!ok) await compose('logs', '--no-color', '--tail', '80');
await clean();
process.exitCode = ok ? 0 : 1;
