// SPDX-License-Identifier: Apache-2.0
// The one-off job that writes the console's OIDC client (@vrata/db): the database as the schema
// owner, the KEK file, and the address and secret of the console.
import { filePath, publicOrigin, secret, secretText } from '../fields.js';
import { defineConfig } from '../load.js';
import type { Secret } from '../secret.js';
import {
	buildDatabase,
	buildRuntime,
	databaseFields,
	runtimeFields,
	type DatabaseConfig,
	type RuntimeConfig,
} from './shared.js';

const MIN_CLIENT_SECRET_LENGTH = 32;

export interface ConsoleClientConfig extends RuntimeConfig {
	readonly database: DatabaseConfig;
	/** Encrypts the client secret. */
	readonly kekFile: string;
	readonly publicConsoleUrl: string;
	/** The same file the console reads. */
	readonly consoleClientSecret: Secret;
}

export const consoleClientConfig = defineConfig({
	service: 'console-client',
	fields: {
		...runtimeFields,
		...databaseFields,
		VRATA_KEK_FILE: filePath(),
		VRATA_PUBLIC_CONSOLE_URL: publicOrigin(),
		VRATA_CONSOLE_CLIENT_SECRET: secret(secretText(MIN_CLIENT_SECRET_LENGTH)),
	},
	build: (values): ConsoleClientConfig => ({
		...buildRuntime(values),
		database: buildDatabase(values),
		kekFile: values.VRATA_KEK_FILE,
		publicConsoleUrl: values.VRATA_PUBLIC_CONSOLE_URL,
		consoleClientSecret: values.VRATA_CONSOLE_CLIENT_SECRET,
	}),
});
