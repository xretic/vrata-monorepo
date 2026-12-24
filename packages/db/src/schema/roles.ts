// SPDX-License-Identifier: Apache-2.0
import { foreignKey, index, primaryKey, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, vrata } from './common.js';
import { realms } from './realms.js';
import { users } from './users.js';

export const roles = vrata.table(
  'roles',
  {
    id: id(),
    realmId: uuid('realm_id')
      .notNull()
      .references(() => realms.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
  },
  (table) => [
    unique('roles_realm_name_key').on(table.realmId, table.name),
    unique('roles_realm_id_id_key').on(table.realmId, table.id),
  ],
);

/**
 * Role assignments. `realm_id` plus composite foreign keys make it impossible to give a user a
 * role from another realm (for example a `system` admin role to a `default` realm user).
 */
export const userRoles = vrata.table(
  'user_roles',
  {
    realmId: uuid('realm_id').notNull(),
    userId: uuid('user_id').notNull(),
    roleId: uuid('role_id').notNull(),
  },
  (table) => [
    primaryKey({ name: 'user_roles_pkey', columns: [table.userId, table.roleId] }),
    foreignKey({
      name: 'user_roles_user_fk',
      columns: [table.realmId, table.userId],
      foreignColumns: [users.realmId, users.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'user_roles_role_fk',
      columns: [table.realmId, table.roleId],
      foreignColumns: [roles.realmId, roles.id],
    }).onDelete('cascade'),
    index('user_roles_role_idx').on(table.roleId),
  ],
);
