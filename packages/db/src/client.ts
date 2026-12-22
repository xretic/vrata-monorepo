// SPDX-License-Identifier: Apache-2.0
// Connection pool per service role (SEC-DATA-02): each service passes its own DatabaseConfig,
// whose user is that service's least-privilege role.

import type { DatabaseConfig } from '@vrata/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Database } from './repositories/audit.js';

export interface DatabaseHandle {
  readonly db: Database;
  /** Rejects when the database cannot answer; used by readiness checks. */
  ping(): Promise<void>;
  close(): Promise<void>;
}

export interface DatabaseOptions {
  readonly maxConnections?: number;
  readonly applicationName?: string;
  /** A connection broke outside a query (restart, failover, idle timeout); for logging. */
  readonly onConnectionError?: (error: Error) => void;
}

/** Waiting longer for a connection than this fails the request instead of hanging it. */
const CONNECTION_TIMEOUT_MS = 5_000;

export function createDatabase(
  config: DatabaseConfig,
  options: DatabaseOptions = {},
): DatabaseHandle {
  const pool = new pg.Pool({
    host: config.host,
    port: config.port,
    database: config.name,
    user: config.user,
    password: config.password.reveal(),
    max: options.maxConnections ?? 10,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    ...(options.applicationName === undefined ? {} : { application_name: options.applicationName }),
  });
  // An 'error' event without a listener ends the process. The pool reports idle connections; a
  // connection checked out by a transaction reports its own, between two queries.
  const report = (error: Error): void => {
    // pg-pool attaches the whole client, backend cancel key included: nothing for a log.
    Reflect.deleteProperty(error, 'client');
    options.onConnectionError?.(error);
  };
  pool.on('error', report);
  pool.on('connect', (client) => {
    client.on('error', (error) => {
      // While idle the pool's own listener reports it as well; once is enough.
      if (client.listenerCount('error') === 1) report(error);
    });
  });
  return {
    db: drizzle({ client: pool }),
    ping: async () => {
      await pool.query('select 1');
    },
    close: () => pool.end(),
  };
}
