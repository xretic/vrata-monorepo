// SPDX-License-Identifier: Apache-2.0
// GET /v1/me (B1.19): who the token belongs to and what it may do; the console shows it and uses
// `mfa` to ask for a step-up before offering writes.

import { Controller, Get } from '@nestjs/common';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import { permissionsOf } from '../auth/permissions.js';

interface MeResponse {
  readonly sub: string;
  readonly roles: readonly string[];
  readonly permissions: readonly string[];
  readonly mfa: boolean;
}

@Controller('me')
export class MeController {
  @Get()
  @AdminRoute('read')
  me(@Admin() admin: AdminPrincipal): MeResponse {
    return {
      sub: admin.sub,
      roles: [...admin.roles],
      permissions: [...permissionsOf(admin.roles)],
      mfa: admin.mfa,
    };
  }
}
