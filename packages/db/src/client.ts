// SPDX-License-Identifier: Apache-2.0
// Connection pool per service role (SEC-DATA-02): each service passes its own DatabaseConfig,
// whose user is that service's least-privilege role.

import type { DatabaseConfig } from '@vrata/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Database } from './repositories/audit.js';

export interface DatabaseHandle {
  readonly db: Database;
  close(): Promise<void>;
}

export function createDatabase(
  config: DatabaseConfig,
  options: { readonly maxConnections?: number; readonly applicationName?: string } = {},
): DatabaseHandle {
  const pool = new pg.Pool({
    host: config.host,
    port: config.port,
    database: config.name,
    user: config.user,
    password: config.password.reveal(),
    max: options.maxConnections ?? 10,
    ...(options.applicationName === undefined ? {} : { application_name: options.applicationName }),
  });
  return { db: drizzle({ client: pool }), close: () => pool.end() };
}
