// SPDX-License-Identifier: Apache-2.0
// /v1/realms/{realm}/audit (B1.20): read-only, newest first.

import { Controller, Get, Param, Query } from '@nestjs/common';
import { auditQuery, realmSlug } from '@vrata/contracts/admin';
import { AdminRoute } from '../auth/admin.guard.js';
import { auditBody, InjectServices, readPage, parse, realmId } from './http.js';
import type { AdminServices } from './services.js';

@Controller('realms/:realm/audit')
export class AuditController {
  readonly #services: AdminServices;

  constructor(@InjectServices() services: AdminServices) {
    this.#services = services;
  }

  @Get()
  @AdminRoute('read')
  async query(@Param('realm') realm: unknown, @Query() query: unknown) {
    const id = await realmId(this.#services, realm, realmSlug);
    const { before, action, targetType, targetId, actorId, limit } = parse(auditQuery, query);
    const filter = {
      ...(before === undefined ? {} : { before: BigInt(before) }),
      ...(action === undefined ? {} : { action }),
      ...(targetType === undefined ? {} : { targetType }),
      ...(targetId === undefined ? {} : { targetId }),
      ...(actorId === undefined ? {} : { actorId }),
    };
    return readPage(
      limit,
      (count) => this.#services.queryAudit(id, { ...filter, limit: count }),
      (event) => event.id,
      auditBody,
    );
  }
}
