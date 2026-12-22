// SPDX-License-Identifier: Apache-2.0
// The worker on real PostgreSQL and Valkey: BullMQ under the application's Valkey ACL, two
// replicas, and a clean stop. Everything else in this app is tested with faked ports.

import { loadConfigOrExit, workerConfig } from '@vrata/config';
import { registerUser, schema } from '@vrata/db';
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
import { connect } from './stack.js';

const config = loadConfigOrExit(workerConfig);
const logger = createLogger({ service: 'worker-integration', level: 'warn' });
const admin = connect('vrata_admin');
const idp = connect('vrata_idp');
const valkey = new Redis(config.valkey.url, {
  username: config.valkey.user,
  password: config.valkey.password.reveal(),
});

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

let replicas: RunningWorker[] = [];
let realmId = '';

beforeAll(async () => {
  const slug = `wrk-${Date.now().toString(36)}`;
  const [realm] = await admin.db
    .insert(schema.realms)
    .values({ slug, displayName: 'Worker' })
    .returning({ id: schema.realms.id });
  if (realm === undefined) throw new Error('no realm');
  realmId = realm.id;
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
          passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$b2xkb2xkb2xk',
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

  it('runs the purge as its own role', async () => {
    await idp.db.insert(schema.oidcPayloads).values({
      realmId,
      type: 'Session',
      id: 'long-gone',
      payloadEnc: new Uint8Array(1),
      expiresAt: new Date(Date.now() - 3_600_000),
    });
    const purge = replicas[0]?.service.runtime?.jobs.find((job) => job.name === 'purge-expired');
    const counts = await purge?.run(new AbortController().signal);
    expect(counts?.['oidcPayloads']).toBeGreaterThanOrEqual(1);
  });

  it('stops cleanly, well inside the shutdown limit', async () => {
    const started = performance.now();
    await Promise.all(replicas.map((replica) => replica.stop('SIGTERM')));
    expect(performance.now() - started).toBeLessThan(8_000);
  });
});
