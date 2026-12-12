// SPDX-License-Identifier: Apache-2.0
// Shared building blocks of the schema (docs/architecture/data-model.md#conventions).

import { sql } from 'drizzle-orm';
import { customType, pgSchema, timestamp, uuid } from 'drizzle-orm/pg-core';

/** All tables live in `vrata`; `public` is closed (infra/postgres/init). */
export const vrata = pgSchema('vrata');

/** Case-insensitive text. The extension lives in `vrata`, the search_path of every role. */
export const citext = customType<{ data: string }>({ dataType: () => 'citext' });

export const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

/** UUIDv7 from PostgreSQL 18: sorts by creation time and does not leak counts. */
export const uuidv7 = () => uuid().default(sql`uuidv7()`);

export const at = () => timestamp({ withTimezone: true });
