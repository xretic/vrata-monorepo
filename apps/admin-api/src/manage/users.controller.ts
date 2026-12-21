// SPDX-License-Identifier: Apache-2.0
// /v1/realms/{realm}/users (B1.20): search, read, disable/enable, revoke sessions.

import {
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { realmSlug, userIdParam, userSearchQuery } from '@vrata/contracts/admin';
import type { UserCommandResult } from '@vrata/db';
import type { FastifyRequest } from 'fastify';
import { Admin, AdminRoute, type AdminPrincipal } from '../auth/admin.guard.js';
import {
  actorOf,
  InjectServices,
  nextCursor,
  parse,
  realmId,
  userBody,
  userDetailsBody,
} from './http.js';
import type { AdminServices } from './services.js';

function revoked(result: UserCommandResult) {
  if (!result.ok) throw new NotFoundException();
  return { revoked: result.revoked };
}

@Controller('realms/:realm/users')
export class UsersController {
  readonly #services: AdminServices;

  constructor(@InjectServices() services: AdminServices) {
    this.#services = services;
  }

  @Get()
  @AdminRoute('read')
  async search(@Param('realm') realm: unknown, @Query() query: unknown) {
    const id = await realmId(this.#services, realm, realmSlug);
    const input = parse(userSearchQuery, query);
    const items = await this.#services.searchUsers(id, input);
    return { items: items.map(userBody), next: nextCursor(items, input.limit, (u) => u.id) };
  }

  @Get(':userId')
  @AdminRoute('read')
  async get(@Param('realm') realm: unknown, @Param('userId') userId: unknown) {
    const id = await realmId(this.#services, realm, realmSlug);
    const user = await this.#services.getUser(id, parse(userIdParam, userId));
    if (user === undefined) throw new NotFoundException();
    return userDetailsBody(user);
  }

  /** Also signs the user out everywhere. Nobody disables themselves (no locked-out owners). */
  @Post(':userId/disable')
  @HttpCode(200)
  @AdminRoute('write')
  async disable(
    @Param('realm') realm: unknown,
    @Param('userId') userId: unknown,
    @Admin() admin: AdminPrincipal,
    @Req() request: FastifyRequest,
  ) {
    const id = await realmId(this.#services, realm, realmSlug);
    const target = parse(userIdParam, userId);
    // UUIDs compare case-insensitively (in Postgres too): A-F must not slip past this check.
    if (target.toLowerCase() === admin.sub.toLowerCase()) throw new ConflictException();
    return revoked(
      await this.#services.setUserStatus(id, target, 'disabled', actorOf(admin, request)),
    );
  }

  @Post(':userId/enable')
  @HttpCode(200)
  @AdminRoute('write')
  async enable(
    @Param('realm') realm: unknown,
    @Param('userId') userId: unknown,
    @Admin() admin: AdminPrincipal,
    @Req() request: FastifyRequest,
  ) {
    const id = await realmId(this.#services, realm, realmSlug);
    const target = parse(userIdParam, userId);
    return revoked(
      await this.#services.setUserStatus(id, target, 'active', actorOf(admin, request)),
    );
  }

  @Post(':userId/revoke-sessions')
  @HttpCode(200)
  @AdminRoute('write')
  async revokeSessions(
    @Param('realm') realm: unknown,
    @Param('userId') userId: unknown,
    @Admin() admin: AdminPrincipal,
    @Req() request: FastifyRequest,
  ) {
    const id = await realmId(this.#services, realm, realmSlug);
    const target = parse(userIdParam, userId);
    return revoked(await this.#services.revokeUserSessions(id, target, actorOf(admin, request)));
  }
}
