// SPDX-License-Identifier: Apache-2.0
// SEC-SESS-03: state-changing interaction calls come from the login pages only: same Origin as
// VRATA_PUBLIC_AUTH_URL and a JSON body. HTML forms cannot send JSON cross-site, and the
// interaction cookie is SameSite=Lax.

import {
	ForbiddenException,
	Inject,
	Injectable,
	UnsupportedMediaTypeException,
	type CanActivate,
	type ExecutionContext,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { INTERACTION_DEPS, type InteractionDeps } from './services.js';

const JSON_TYPE = /^application\/json\s*(;|$)/i;

export function requireJson(request: FastifyRequest): void {
	if (!JSON_TYPE.test(request.headers['content-type'] ?? ''))
		throw new UnsupportedMediaTypeException();
}

@Injectable()
export class JsonOriginGuard implements CanActivate {
	readonly #origin: string;

	constructor(@Inject(INTERACTION_DEPS) deps: InteractionDeps) {
		this.#origin = new URL(deps.publicAuthUrl).origin;
	}

	canActivate(context: ExecutionContext): boolean {
		const request = context.switchToHttp().getRequest<FastifyRequest>();
		if (request.method === 'GET' || request.method === 'HEAD') return true;
		if (request.headers.origin !== this.#origin) throw new ForbiddenException();
		requireJson(request);
		return true;
	}
}
