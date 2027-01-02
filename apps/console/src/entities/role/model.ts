// SPDX-License-Identifier: Apache-2.0
import type { RoleResponse } from '@vrata/contracts/admin';

/** A role of an organization or a group of roles (ADR-0026). In lists they stand from the strongest down. */
export type Role = RoleResponse;
