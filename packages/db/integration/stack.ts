// SPDX-License-Identifier: Apache-2.0
// The database roles as the services use them, on the PostgreSQL that `pnpm test:integration`
// started. Passwords come from the generated development secrets, as files.

import {
  defineConfig,
  host,
  loadConfigOrExit,
  port,
  secret,
  secretText,
  text,
  withDefault,
} from '@vrata/config';
import pg from 'pg';
import { createDatabase } from '../src/client.js';

const password = () => secret(secretText(16));

const stack = loadConfigOrExit(
  defineConfig({
    service: 'integration-tests',
    fields: {
      VRATA_DATABASE_HOST: host(),
      VRATA_DATABASE_PORT: withDefault(port(), '5432'),
      VRATA_DATABASE_NAME: text(),
      VRATA_PG_OWNER_PASSWORD: password(),
      VRATA_PG_IDP_PASSWORD: password(),
      VRATA_PG_ADMIN_PASSWORD: password(),
      VRATA_PG_WORKER_PASSWORD: password(),
    },
    build: (values) => values,
  }),
);

const PASSWORDS = {
  vrata_owner: stack.VRATA_PG_OWNER_PASSWORD,
  vrata_idp: stack.VRATA_PG_IDP_PASSWORD,
  vrata_admin: stack.VRATA_PG_ADMIN_PASSWORD,
  vrata_worker: stack.VRATA_PG_WORKER_PASSWORD,
};
type Role = keyof typeof PASSWORDS;

const connection = (user: Role) => ({
  host: stack.VRATA_DATABASE_HOST,
  port: stack.VRATA_DATABASE_PORT,
  user,
});

/** A service's pool, made by the production code. */
export const connect = (role: Role, maxConnections = 12) =>
  createDatabase(
    { ...connection(role), name: stack.VRATA_DATABASE_NAME, password: PASSWORDS[role] },
    { maxConnections },
  );

/** Plain connections, for fixtures and for holding a transaction open. */
export const rawPool = (role: Role) =>
  new pg.Pool({
    ...connection(role),
    database: stack.VRATA_DATABASE_NAME,
    password: PASSWORDS[role].reveal(),
    max: 4,
  });

/** Starts `count` calls at once and waits for all of them. */
export const race = <T>(count: number, run: (index: number) => Promise<T>): Promise<T[]> =>
  Promise.all(Array.from({ length: count }, (_, index) => run(index)));

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
