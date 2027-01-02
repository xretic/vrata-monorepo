// SPDX-License-Identifier: Apache-2.0
// Production wiring of admin-api: one pool for the vrata_admin database role, the KEK keyring
// (client secrets), the guard (B1.19: public keys of the `system` realm, roles of the caller)
// and the v1 storage services (B1.20).

import type { AdminApiConfig } from '@vrata/config';
import { loadKeyringFile } from '@vrata/crypto';
import { auditHeads, createDatabase, findAccess, loadPublicSigningKeys } from '@vrata/db';
import type { HealthContributor } from '@vrata/extensions';
import type { Logger } from '@vrata/logger';
import { createPasswordSetter, createWorkLimiter, loadCommonPasswords } from '@vrata/passwords';
import { dependencyCheck } from '@vrata/server';
import { createAvatars, createObjectStore } from '@vrata/storage';
import { startAuditAnchors } from './audit/anchors.js';
import type { AdminAuthDeps } from './auth/admin.guard.js';
import { createAdminTokenVerifier } from './auth/token.js';
import { createAdminServices, type AdminServices } from './manage/services.js';

/** Everything the /v1 API needs; without it only health is served. */
export interface AdminApiDeps {
	readonly auth: AdminAuthDeps;
	readonly services: AdminServices;
	/** Core readiness checks (database), reported next to those of extensions. */
	readonly health?: readonly HealthContributor[];
}

/** argon2id takes 64 MiB at a time: 2 are a quarter of what the container has (SEC-AUTH-05). */
const ADMIN_PASSWORD_WORK = { concurrency: 2, queue: 8 };

export interface AdminRuntime extends AdminApiDeps {
	close(): Promise<void>;
}

export function createAdminRuntime(
	config: Pick<
		AdminApiConfig,
		'vrataEnv' | 'database' | 'adminIssuer' | 'kekFile' | 'consoleRegistration' | 'storage'
	>,
	logger: Logger,
): AdminRuntime {
	const keyring = loadKeyringFile(config.kekFile);
	const database = createDatabase(config.database, {
		applicationName: 'vrata-admin-api',
		onConnectionError: (error) => {
			logger.warn({ err: error }, 'database connection lost');
		},
	});
	const { db } = database;
	const objects = createObjectStore(config.storage, config.vrataEnv);
	const stopAnchors = startAuditAnchors({ heads: () => auditHeads(db), logger });
	return {
		auth: {
			verify: createAdminTokenVerifier({
				issuer: config.adminIssuer,
				loadKeys: () => loadPublicSigningKeys(db, 'system'),
			}),
			findAccess: (userId, realm) => findAccess(db, userId, realm),
			openRegistration: config.consoleRegistration === 'open',
		},
		services: createAdminServices(
			db,
			keyring,
			createAvatars(objects),
			createPasswordSetter({
				blocklist: loadCommonPasswords(),
				work: createWorkLimiter(ADMIN_PASSWORD_WORK),
			}),
			(error) => {
				logger.warn({ err: error }, 'an unused picture stays in the storage');
			},
		),
		health: [dependencyCheck('database', () => database.ping())],
		close: async () => {
			await stopAnchors();
			await objects.close();
			await database.close();
		},
	};
}
