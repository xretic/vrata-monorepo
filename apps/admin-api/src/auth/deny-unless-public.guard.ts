// SPDX-License-Identifier: Apache-2.0
// Fail-closed default for the management API: every route that is not marked @Public() answers
// the uniform 401 until B1.19 replaces this guard with the JWT and permission guards. A
// controller added before then cannot go live without authentication by mistake.

import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC } from '@vrata/server-kit';

@Injectable()
export class DenyUnlessPublicGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) return true;
    // No message: the filter answers `{ "error": "unauthorized" }` whatever it says.
    throw new UnauthorizedException();
  }
}
