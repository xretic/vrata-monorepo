// SPDX-License-Identifier: Apache-2.0
import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = Symbol('IS_PUBLIC');

/**
 * Marks a route that deliberately has no authentication guard (.claude/rules/backend.md).
 * Every use carries a comment saying why. Auth guards added later skip routes marked here.
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);
