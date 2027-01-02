// SPDX-License-Identifier: Apache-2.0
import { cidrList, filePath, optional, port, secretLines, withDefault } from '../fields.js';
import type { VrataEnv } from '../fields.js';
import { defineConfig } from '../load.js';
import type { Secret } from '../secret.js';
import {
	buildDatabase,
	buildRuntime,
	buildStorage,
	buildValkey,
	checkStorage,
	consoleRegistrationField,
	databaseFields,
	publicAuthUrlField,
	runtimeFields,
	storageFields,
	valkeyFields,
	type ConsoleRegistration,
	type DatabaseConfig,
	type RuntimeConfig,
	type StorageConfig,
	type ValkeyConfig,
} from './shared.js';

/** Cookie signing keys: generated dev keys are 43 characters; refuse anything much weaker. */
const MIN_COOKIE_KEY_LENGTH = 32;

export interface IdpConfig extends RuntimeConfig {
	readonly vrataEnv: VrataEnv;
	readonly consoleRegistration: ConsoleRegistration;
	readonly publicAuthUrl: string;
	/** Public listener (OIDC endpoints) and internal listener (health, interaction details). */
	readonly listeners: { readonly public: number; readonly internal: number };
	readonly database: DatabaseConfig;
	readonly valkey: ValkeyConfig;
	/** Path to the key-encryption key; @vrata/crypto reads it (key material stays out of config). */
	readonly kekFile: string;
	/** Uploaded pictures (ADR-0025). */
	readonly storage: StorageConfig;
	/** Newest first. */
	readonly cookieKeys: readonly Secret[];
	/** Reverse proxies whose forwarded headers are trusted; empty = trust none. */
	readonly trustedProxyCidrs: readonly string[];
}

export const idpConfig = defineConfig({
	service: 'idp',
	fields: {
		...runtimeFields,
		...publicAuthUrlField,
		...consoleRegistrationField,
		PORT: withDefault(port(), '3000'),
		INTERNAL_PORT: withDefault(port(), '3010'),
		...databaseFields,
		...valkeyFields,
		...storageFields,
		VRATA_KEK_FILE: filePath(),
		VRATA_COOKIE_KEYS: secretLines(MIN_COOKIE_KEY_LENGTH),
		VRATA_TRUSTED_PROXY_CIDRS: optional(cidrList()),
	},
	check: (values, { vrataEnv }) => [
		...(values.PORT === values.INTERNAL_PORT
			? [
					{
						variable: 'INTERNAL_PORT',
						message:
							'must differ from PORT (internal endpoints stay off the public listener)',
					},
				]
			: []),
		...checkStorage(values, vrataEnv),
	],
	build: (values, { vrataEnv }): IdpConfig => ({
		vrataEnv,
		...buildRuntime(values),
		consoleRegistration: values.VRATA_CONSOLE_REGISTRATION,
		publicAuthUrl: values.VRATA_PUBLIC_AUTH_URL,
		listeners: { public: values.PORT, internal: values.INTERNAL_PORT },
		database: buildDatabase(values),
		valkey: buildValkey(values),
		kekFile: values.VRATA_KEK_FILE,
		storage: buildStorage(values),
		cookieKeys: values.VRATA_COOKIE_KEYS,
		trustedProxyCidrs: values.VRATA_TRUSTED_PROXY_CIDRS ?? [],
	}),
});
