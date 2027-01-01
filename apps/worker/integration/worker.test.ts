// SPDX-License-Identifier: Apache-2.0
// The worker on real PostgreSQL and Valkey: BullMQ under the application's Valkey ACL, two
// replicas, and a clean stop. Everything else in this app is tested with faked ports.

import { loadConfigOrExit, workerConfig } from '@vrata/config';
import { REALM_CHANGED_CHANNEL } from '@vrata/contracts/events';
import { createClient, registerUser, requestPasswordReset, schema, verifyEmail } from '@vrata/db';
import {
	contribute,
	defineExtension,
	eventsSubscriberPoint,
	type ExtensionRegistry,
} from '@vrata/extensions';
import { createLogger } from '@vrata/logger';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startWorker, type RunningWorker } from '../src/bootstrap.js';
import { createWorkerRuntime } from '../src/runtime.js';
import { connect, keyring } from './stack.js';

const config = loadConfigOrExit(workerConfig);
const logger = createLogger({ service: 'worker-integration', level: 'warn' });
const admin = connect('vrata_admin');
const idp = connect('vrata_idp');
const valkey = new Redis(config.valkey.url, {
	username: config.valkey.user,
	password: config.valkey.password.reveal(),
});

const PASSWORD_HASH = '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$b2xkb2xkb2xk';

const delivered: string[] = [];
const recorder = defineExtension({
	name: 'integration-recorder',
	version: '0.0.0',
	requires: { entitlements: [] },
	contributes: [
		contribute(eventsSubscriberPoint, {
			name: 'recorder',
			handles: ['user.created'],
			handle: (event) => {
				delivered.push(event.id);
				return Promise.resolve();
			},
		}),
	],
});

const start = () =>
	startWorker({ port: 0 }, logger, { extensions: [recorder] }, (registry: ExtensionRegistry) =>
		createWorkerRuntime(config, registry.resolveAll(eventsSubscriberPoint), logger),
	);

/** What Mailpit holds for one address, newest first. */
async function inbox(
	address: string,
): Promise<{ readonly subject: string; readonly text: string }[]> {
	if (config.mail.provider.kind !== 'mailpit') throw new Error('expected Mailpit');
	const api = `${config.mail.provider.url}/api/v1`;
	const query = new URLSearchParams({ query: `to:"${address}"` });
	const list = (await (await fetch(`${api}/search?${query.toString()}`)).json()) as {
		messages: { ID: string }[];
	};
	return Promise.all(
		list.messages.map(async ({ ID }) => {
			const mail = (await (await fetch(`${api}/message/${ID}`)).json()) as {
				Subject: string;
				Text: string;
			};
			return { subject: mail.Subject, text: mail.Text };
		}),
	);
}

let replicas: RunningWorker[] = [];
let realmId = '';
let realmSlug = '';
/** The site whose page the links in the e-mails open (SEC-API-06). */
const site = { headlessClientId: `site-${Date.now().toString(36)}` };

beforeAll(async () => {
	const slug = `wrk-${Date.now().toString(36)}`;
	const [realm] = await admin.db
		.insert(schema.realms)
		.values({ slug, displayName: 'Worker' })
		.returning({ id: schema.realms.id });
	if (realm === undefined) throw new Error('no realm');
	realmId = realm.id;
	realmSlug = slug;
	const created = await createClient(
		admin.db,
		keyring,
		realmId,
		{
			clientId: site.headlessClientId,
			name: 'Site',
			verifyEmailUri: 'https://site.example.test/verify',
			resetPasswordUri: 'https://site.example.test/reset',
		},
		{ adminId: 'integration' },
	);
	if (!created.ok) throw new Error('no client');
	replicas = await Promise.all([start(), start()]);
});

afterAll(async () => {
	valkey.disconnect();
	await Promise.all([admin.close(), idp.close()]);
});

describe('the worker with two replicas', () => {
	it('B0.5: Valkey refuses keys outside the vrata: prefix', async () => {
		await expect(valkey.set('elsewhere', '1')).rejects.toThrow(/NOPERM/);
		expect(await valkey.set('vrata:integration', '1', 'EX', 5)).toBe('OK');
	});

	it('is ready, with the database and Valkey up', async () => {
		for (const replica of replicas) {
			const response = await replica.service.app.inject({ method: 'GET', url: '/readyz' });
			expect(response.json()).toEqual({
				status: 'up',
				checks: [
					{ name: 'database', status: 'up' },
					{ name: 'valkey', status: 'up' },
				],
			});
		}
	});

	it('has one scheduler per job, under the allowed prefix', async () => {
		const queue = replicas[0]?.service.runtime?.ports.queue();
		if (queue === undefined) throw new Error('no queue');
		const keys = (await queue.getJobSchedulers()).map((scheduler) => scheduler.key).sort();
		await queue.close();
		expect(keys).toEqual(['outbox-relay', 'purge-expired', 'rotate-signing-keys']);
	});

	it('delivers each event once through the scheduled relay', async () => {
		const users = await Promise.all(
			Array.from({ length: 20 }, (_, index) =>
				registerUser(idp.db, {
					realmId,
					email: `u${String(index)}@example.test`,
					passwordHash: PASSWORD_HASH,
				}),
			),
		);
		await vi.waitFor(
			() => {
				expect(delivered.length).toBeGreaterThanOrEqual(users.length);
			},
			{ timeout: 30_000, interval: 250 },
		);
		expect(new Set(delivered).size).toBe(delivered.length);
	});

	it('B1.7: tells every idp that listens which realm changed', async () => {
		const listener = valkey.duplicate();
		const heard: string[] = [];
		listener.on('message', (_channel, slug) => heard.push(slug));
		try {
			await listener.subscribe(REALM_CHANGED_CHANNEL);
			await admin.db.insert(schema.domainEvents).values({
				realmId,
				type: 'realm.changed',
				version: 1,
				payload: { slug: realmSlug },
			});
			await vi.waitFor(
				() => {
					expect(heard).toContain(realmSlug);
				},
				{ timeout: 30_000, interval: 250 },
			);
		} finally {
			listener.disconnect();
		}
	});

	it('SEC-AUTH-06: mails a link that verifies the address once', async () => {
		const email = `ada-${realmId}@example.test`;
		await registerUser(idp.db, { realmId, email, passwordHash: PASSWORD_HASH, ...site });
		const mails = await vi.waitFor(
			async () => {
				const found = await inbox(email);
				expect(found).toHaveLength(1);
				return found;
			},
			{ timeout: 30_000, interval: 250 },
		);
		expect(mails[0]?.subject).toBe('Confirm your e-mail address for Worker');
		const token =
			/https:\/\/site\.example\.test\/verify#token=([\w-]{43})/.exec(
				mails[0]?.text ?? '',
			)?.[1] ?? '';
		const knows = () => Promise.resolve(true);
		expect(await verifyEmail(idp.db, realmId, token, knows)).toMatchObject({ ok: true });
		expect(await verifyEmail(idp.db, realmId, token, knows)).toEqual({
			ok: false,
			reason: 'invalid_token',
		});
	});

	it('does not let a stranger flood a mailbox with reset mails', async () => {
		const email = `flood-${realmId}@example.test`;
		await registerUser(idp.db, { realmId, email, passwordHash: PASSWORD_HASH });
		for (let request = 0; request < 8; request += 1) {
			await requestPasswordReset(idp.db, realmId, email, site);
		}
		// Events are taken oldest first: once this one arrived, the requests above are done.
		const after = `after-${realmId}@example.test`;
		await registerUser(idp.db, { realmId, email: after, passwordHash: PASSWORD_HASH, ...site });
		await vi.waitFor(
			async () => {
				expect(await inbox(after)).toHaveLength(1);
			},
			{ timeout: 30_000, interval: 250 },
		);
		// The other replica may still hold the last of them.
		await new Promise((done) => setTimeout(done, 1_000));
		const resets = (await inbox(email)).filter(({ subject }) => subject.startsWith('Reset'));
		expect(resets).toHaveLength(5);
	});

	it('runs the purge as its own role', async () => {
		await idp.db.insert(schema.oidcPayloads).values({
			realmId,
			type: 'Session',
			id: 'long-gone',
			payloadEnc: new Uint8Array(1),
			expiresAt: new Date(Date.now() - 3_600_000),
		});
		const purge = replicas[0]?.service.runtime?.jobs.find(
			(job) => job.name === 'purge-expired',
		);
		const counts = await purge?.run(new AbortController().signal);
		expect(counts?.['oidcPayloads']).toBeGreaterThanOrEqual(1);
	});

	it('stops cleanly, well inside the shutdown limit', async () => {
		const started = performance.now();
		await Promise.all(replicas.map((replica) => replica.stop('SIGTERM')));
		expect(performance.now() - started).toBeLessThan(8_000);
	});
});
