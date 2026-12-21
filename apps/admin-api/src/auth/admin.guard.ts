// SPDX-License-Identifier: Apache-2.0
// The admin-api guard (B1.19). Order: bearer token → signature and claims (system realm,
// aud=vrata-admin-api) → scope `admin` → second factor for writes → roles of the user, read
// from the database on every request; writes in the `system` realm need `manage_admins`. Failures are 401/403 with a fixed body; the reason is in
// `WWW-Authenticate` (RFC 6750, RFC 9470 step-up), never in the body.

import {
  applyDecorators,
  createParamDecorator,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AdminRole } from '@vrata/db';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { isWrite, permissionsOf, requiredPermission, type Permission } from './permissions.js';
import { ACR_MFA, ADMIN_SCOPE, type AdminClaims, type TokenCheck } from './token.js';

export interface AdminAuthDeps {
  verify(token: string): Promise<TokenCheck>;
  findRoles(userId: string): Promise<readonly AdminRole[]>;
}

export const ADMIN_AUTH = Symbol('ADMIN_AUTH');
const ADMIN_PERMISSION = 'vrata:admin-permission';
const SAFE_METHODS = new Set(['GET', 'HEAD']);
const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/;

export interface AdminPrincipal extends AdminClaims {
  readonly roles: readonly AdminRole[];
  readonly mfa: boolean;
}

const principals = new WeakMap<FastifyRequest, AdminPrincipal>();

function challenge(reply: FastifyReply, attributes = ''): UnauthorizedException {
  void reply.header('www-authenticate', `Bearer realm="vrata-admin-api"${attributes}`);
  return new UnauthorizedException();
}

@Injectable()
export class AdminGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #deps: AdminAuthDeps;

  constructor(reflector: Reflector, @Inject(ADMIN_AUTH) deps: AdminAuthDeps) {
    this.#reflector = reflector;
    this.#deps = deps;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permission = this.#reflector.getAllAndOverride<Permission | undefined>(ADMIN_PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    // A route without a declared permission is a programming error: deny.
    if (permission === undefined) throw new ForbiddenException();
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();

    const header = request.headers.authorization;
    const token = typeof header === 'string' ? BEARER.exec(header)?.[1] : undefined;
    if (token === undefined) throw challenge(reply);
    const checked = await this.#deps.verify(token);
    if (!checked.ok) throw challenge(reply, ', error="invalid_token"');
    const { claims } = checked;
    if (!claims.scopes.includes(ADMIN_SCOPE)) {
      void reply.header(
        'www-authenticate',
        `Bearer realm="vrata-admin-api", error="insufficient_scope", scope="${ADMIN_SCOPE}"`,
      );
      throw new ForbiddenException();
    }
    const mfa = claims.acr === ACR_MFA;
    // Writes need a second factor, whatever the route declared, if the method changes state.
    if ((isWrite(permission) || !SAFE_METHODS.has(request.method)) && !mfa) {
      throw challenge(reply, `, error="insufficient_user_authentication", acr_values="${ACR_MFA}"`);
    }
    const roles = await this.#deps.findRoles(claims.sub);
    const params = request.params as Readonly<Record<string, unknown>> | undefined;
    if (!permissionsOf(roles).has(requiredPermission(permission, params?.['realm']))) {
      throw new ForbiddenException();
    }
    principals.set(request, { ...claims, roles, mfa });
    return true;
  }
}

/** Every admin-api route: authentication plus the permission it needs (.claude/rules/backend.md). */
export const AdminRoute = (permission: Permission): MethodDecorator & ClassDecorator =>
  applyDecorators(SetMetadata(ADMIN_PERMISSION, permission), UseGuards(AdminGuard));

/** The caller of a guarded route. */
export const Admin = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const principal = principals.get(context.switchToHttp().getRequest<FastifyRequest>());
  // Only reachable on a route without AdminRoute: a programming error.
  if (principal === undefined) throw new ForbiddenException();
  return principal;
});
