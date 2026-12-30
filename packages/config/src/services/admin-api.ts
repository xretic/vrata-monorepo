// SPDX-License-Identifier: Apache-2.0
import { filePath, issuerUrl, optional, port, withDefault } from '../fields.js';
import type { VrataEnv } from '../fields.js';
import { defineConfig } from '../load.js';
import {
	buildDatabase,
	buildRuntime,
	buildValkey,
	consoleRegistrationField,
	databaseFields,
	publicAuthUrlField,
	runtimeFields,
	valkeyFields,
	type ConsoleRegistration,
	type DatabaseConfig,
	type RuntimeConfig,
	type ValkeyConfig,
} from './shared.js';

export interface AdminApiConfig extends RuntimeConfig {
	readonly vrataEnv: VrataEnv;
	readonly consoleRegistration: ConsoleRegistration;
	readonly port: number;
	readonly database: DatabaseConfig;
	/** Provider cache invalidation (pub/sub) and rate limits share Valkey with the idp. */
	readonly valkey: ValkeyConfig;
	readonly kekFile: string;
	/** Issuer of admin access tokens: always the `system` realm (ADR-0010, B1.19). */
	readonly adminIssuer: string;
}

function systemIssuer(publicAuthUrl: string): string {
	return `${publicAuthUrl}/realms/system`;
}

export const adminApiConfig = defineConfig({
	service: 'admin-api',
	fields: {
		...runtimeFields,
		...publicAuthUrlField,
		...consoleRegistrationField,
		PORT: withDefault(port(), '3001'),
		...databaseFields,
		...valkeyFields,
		VRATA_KEK_FILE: filePath(),
		/** Optional: derived from VRATA_PUBLIC_AUTH_URL; if set, it must match. */
		VRATA_ADMIN_ISSUER: optional(issuerUrl()),
	},
	check: (values) => {
		const expected = systemIssuer(values.VRATA_PUBLIC_AUTH_URL);
		return values.VRATA_ADMIN_ISSUER === undefined || values.VRATA_ADMIN_ISSUER === expected
			? []
			: [
					{
						variable: 'VRATA_ADMIN_ISSUER',
						message:
							'must equal VRATA_PUBLIC_AUTH_URL + "/realms/system" (admin tokens come only from the system realm)',
					},
				];
	},
	build: (values, { vrataEnv }): AdminApiConfig => ({
		vrataEnv,
		...buildRuntime(values),
		consoleRegistration: values.VRATA_CONSOLE_REGISTRATION,
		port: values.PORT,
		database: buildDatabase(values),
		valkey: buildValkey(values),
		kekFile: values.VRATA_KEK_FILE,
		adminIssuer: systemIssuer(values.VRATA_PUBLIC_AUTH_URL),
	}),
});
