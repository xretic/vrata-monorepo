// SPDX-License-Identifier: Apache-2.0
// Module graphs of the two listeners. They share nothing at runtime except what bootstrap passes
// in, so a route can never end up on the wrong listener by being imported twice.

import { Module, type DynamicModule } from '@nestjs/common';
import type { HealthContributor } from '@vrata/extensions';
import { HealthModule, type MetricsSource } from '@vrata/server';
import { AVATAR_DEPS, AvatarsController, type AvatarDeps } from './avatars/avatars.controller.js';
import { HeadlessClientGuard } from './headless/client.guard.js';
import { HeadlessAccountController } from './headless/account.controller.js';
import { HeadlessController } from './headless/headless.controller.js';
import {
	AccountController,
	InteractionController,
	InteractionDetailsController,
} from './interaction/interaction.controller.js';
import { JsonOriginGuard } from './interaction/json-origin.guard.js';
import { INTERACTION_DEPS, type InteractionDeps } from './interaction/services.js';

/**
 * Public listener (:3000): OIDC endpoints (mounted by bootstrap), the interaction API for the login
 * pages, the headless API for the backends of sites, and the pictures of their users.
 */
@Module({})
export class PublicModule {
	static forRoot(interaction?: InteractionDeps, avatars?: AvatarDeps): DynamicModule {
		if (interaction === undefined) return { module: PublicModule };
		return {
			module: PublicModule,
			controllers: [
				InteractionController,
				HeadlessController,
				HeadlessAccountController,
				...(avatars === undefined ? [] : [AvatarsController]),
			],
			providers: [
				{ provide: INTERACTION_DEPS, useValue: interaction },
				...(avatars === undefined ? [] : [{ provide: AVATAR_DEPS, useValue: avatars }]),
				JsonOriginGuard,
				HeadlessClientGuard,
			],
		};
	}
}

/**
 * Internal listener (:3010): health, readiness, metrics (SEC-NET-02) and interaction details for
 * the login app's server; the account API later.
 */
@Module({})
export class InternalModule {
	static forRoot(
		contributors: readonly HealthContributor[],
		metrics?: MetricsSource,
		interaction?: InteractionDeps,
	): DynamicModule {
		return {
			module: InternalModule,
			imports: [HealthModule.forRoot(contributors, metrics)],
			...(interaction === undefined
				? {}
				: {
						controllers: [InteractionDetailsController, AccountController],
						providers: [{ provide: INTERACTION_DEPS, useValue: interaction }],
					}),
		};
	}
}
