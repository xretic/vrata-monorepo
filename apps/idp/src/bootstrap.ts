// SPDX-License-Identifier: Apache-2.0
// Reusable bootstrap (ADR-0014): the open-source `main.ts` and enterprise entry points call
// `bootstrapIdp` with their fixed extension list. Two listeners: public (:3000) and internal
// (:3010); health, readiness and metrics exist only on the internal one (SEC-NET-02).

import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { idpConfig, loadConfigOrExit, type IdpConfig } from '@vrata/config';
import {
	createRegistry,
	healthContributorPoint,
	type ExtensionRegistry,
	type HealthContributor,
	type VrataExtension,
} from '@vrata/extensions';
import type { Logger } from '@vrata/logger';
import {
	createServiceApp,
	nodeProcess,
	onceStop,
	runService,
	type MetricsSource,
	type ProcessPort,
	type Stoppable,
} from '@vrata/server';
import { InternalModule, PublicModule } from './modules.js';
import type { InteractionServices } from './interaction/services.js';
import type { Avatars } from '@vrata/storage';
import { mountRealmProviders, type MountOptions } from './oidc/mount.js';
import { createOidcRuntime, type OidcRuntime } from './oidc/runtime.js';

const SERVICE = 'idp';

export interface BootstrapOptions {
	/** Fixed in source code at build time (ADR-0014 rule 1). Empty in the open-source build. */
	readonly extensions: readonly VrataExtension[];
	/** Served at `/metrics` on the internal listener; set by the bootstrap function. */
	readonly metrics?: MetricsSource;
}

/** The OIDC layer of the public listener; absent in tests that only exercise the shell. */
export interface OidcMount extends MountOptions {
	/** Adds the interaction API (public) and interaction details (internal). */
	readonly interaction?: InteractionServices;
	/** Pictures of users, on the public listener (ADR-0025). */
	readonly avatars?: Pick<Avatars, 'read'>;
	/** Core readiness checks (database), reported next to those of extensions. */
	readonly health?: readonly HealthContributor[];
}

/** What `createIdpApps` needs from the configuration; tests pass just this. */
export type IdpAppsConfig = Pick<IdpConfig, 'trustedProxyCidrs'>;

export interface IdpApps {
	readonly registry: ExtensionRegistry;
	readonly publicApp: NestFastifyApplication;
	readonly internalApp: NestFastifyApplication;
	/** Closes the public listener first (stop taking traffic), then the internal one. */
	close(): Promise<void>;
}

/**
 * Builds and initialises both applications without listening. Throws `ExtensionBootstrapError`
 * when the extension list does not fit this build (fail fast, ADR-0014).
 */
export async function createIdpApps(
	config: IdpAppsConfig,
	logger: Logger,
	options: BootstrapOptions,
	oidc?: OidcMount,
): Promise<IdpApps> {
	const registry = createRegistry({
		points: [healthContributorPoint],
		extensions: options.extensions,
	});
	const appOptions = { trustedProxyCidrs: config.trustedProxyCidrs };
	const interaction =
		oidc?.interaction === undefined
			? undefined
			: { ...oidc.interaction, registry: oidc.registry, publicAuthUrl: oidc.publicAuthUrl };
	const publicApp = await createServiceApp(
		PublicModule.forRoot(
			interaction,
			oidc?.avatars && { registry: oidc.registry, avatars: oidc.avatars },
		),
		{
			...appOptions,
			...(oidc === undefined
				? {}
				: {
						configure: (fastify) => {
							mountRealmProviders(fastify, oidc);
						},
					}),
		},
		logger,
	);
	const internalApp = await createServiceApp(
		InternalModule.forRoot(
			[...(oidc?.health ?? []), ...registry.resolveAll(healthContributorPoint)],
			options.metrics,
			interaction,
		),
		appOptions,
		logger,
	);
	return {
		registry,
		publicApp,
		internalApp,
		async close() {
			await publicApp.close();
			await internalApp.close();
		},
	};
}

export type IdpStartConfig = IdpAppsConfig & Pick<IdpConfig, 'listeners'>;

export interface RunningIdp extends Stoppable {
	readonly apps: IdpApps;
}

/** Builds both applications and starts listening. Port 0 picks a free port (tests). */
export async function startIdp(
	config: IdpStartConfig,
	logger: Logger,
	options: BootstrapOptions,
	oidc?: OidcMount & { close(): Promise<void> },
): Promise<RunningIdp> {
	const apps = await createIdpApps(config, logger, options, oidc);
	await apps.internalApp.listen({ port: config.listeners.internal, host: '0.0.0.0' });
	await apps.publicApp.listen({ port: config.listeners.public, host: '0.0.0.0' });
	logger.info(
		{
			public_port: config.listeners.public,
			internal_port: config.listeners.internal,
			extensions: apps.registry.active,
			license: apps.registry.license.state,
		},
		'idp started',
	);
	return {
		apps,
		stop: onceStop(logger, SERVICE, async () => {
			await apps.close();
			await oidc?.close();
		}),
	};
}

/**
 * Entry point used by `main.ts`. Returns undefined when the process is exiting because the idp
 * could not start (invalid configuration or extension list).
 */
export function bootstrapIdp(
	options: BootstrapOptions,
	proc: ProcessPort<Readonly<IdpConfig>> = nodeProcess(() => loadConfigOrExit(idpConfig)),
	oidcRuntime: (config: IdpConfig, logger: Logger) => Promise<OidcRuntime> = createOidcRuntime,
): Promise<RunningIdp | undefined> {
	return runService({
		service: SERVICE,
		proc,
		start: async (config, logger, metrics) =>
			startIdp(config, logger, { ...options, metrics }, await oidcRuntime(config, logger)),
	});
}
