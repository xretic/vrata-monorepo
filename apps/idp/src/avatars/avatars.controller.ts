// SPDX-License-Identifier: Apache-2.0
// GET /realms/{realm}/avatars/{name} (ADR-0025): the pictures behind the `picture` claim. Visitors of a site load
// them from here, so this is the one address of an organization that is meant for a browser (SEC-API-02).

import { Controller, Get, Inject, NotFoundException, Param, Res } from '@nestjs/common';
import { allowCaching, PublicRoute } from '@vrata/server';
import type { Avatars } from '@vrata/storage';
import type { FastifyReply } from 'fastify';
import type { ProviderRegistry } from '../oidc/registry.js';

export interface AvatarDeps {
	readonly registry: ProviderRegistry;
	readonly avatars: Pick<Avatars, 'read'>;
}
export const AVATAR_DEPS = Symbol('AVATAR_DEPS');

/** A day: after that a removed picture is gone from caches too. */
const MAX_AGE_SECONDS = 86_400;

@Controller('realms/:realm/avatars')
export class AvatarsController {
	readonly #deps: AvatarDeps;

	constructor(@Inject(AVATAR_DEPS) deps: AvatarDeps) {
		this.#deps = deps;
	}

	/**
	 * Public, as a picture on a web page has to be. Its name has 256 random bits, so only who was shown the
	 * address finds it (SEC-FILE-03). The people of the console are not here: only the console shows them.
	 */
	@Get(':name')
	@PublicRoute()
	async read(
		@Param('realm') slug: string,
		@Param('name') name: string,
		@Res({ passthrough: true }) reply: FastifyReply,
	): Promise<Buffer> {
		const realm = await this.#deps.registry.get(slug);
		if (realm === undefined || realm.signInPages) throw new NotFoundException();
		const picture = await this.#deps.avatars.read(realm.realmId, name);
		if (picture === undefined) throw new NotFoundException();
		allowCaching(reply, `public, max-age=${String(MAX_AGE_SECONDS)}, immutable`);
		void reply
			.type(picture.contentType)
			// Sites show it on their own pages.
			.header('cross-origin-resource-policy', 'cross-origin')
			// Opened by itself it is a picture and nothing else, whatever it contains.
			.header('content-security-policy', "default-src 'none'; sandbox");
		return Buffer.from(picture.bytes);
	}
}
