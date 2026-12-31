// SPDX-License-Identifier: Apache-2.0
// The database roles as the services use them, on the PostgreSQL that `pnpm test:integration`
// started. Passwords come from the generated development secrets, as files.

import {
	defineConfig,
	host,
	loadConfigOrExit,
	port,
	publicOrigin,
	secret,
	secretText,
	text,
	withDefault,
} from '@vrata/config';
import { createDatabase } from '@vrata/db';

const password = () => secret(secretText(16));

const stack = loadConfigOrExit(
	defineConfig({
		service: 'integration-tests',
		fields: {
			VRATA_DATABASE_HOST: host(),
			VRATA_DATABASE_PORT: withDefault(port(), '5432'),
			VRATA_DATABASE_NAME: text(),
			VRATA_PG_ADMIN_PASSWORD: password(),
			VRATA_PG_WORKER_PASSWORD: password(),
			VRATA_PUBLIC_CONSOLE_URL: publicOrigin(),
			VRATA_CONSOLE_CLIENT_SECRET: password(),
		},
		build: (values) => values,
	}),
);

/** The client of the console, as the seed has written it. */
export const consoleClient = {
	redirectUri: `${stack.VRATA_PUBLIC_CONSOLE_URL}/auth/callback`,
	secret: stack.VRATA_CONSOLE_CLIENT_SECRET,
};

const PASSWORDS = {
	vrata_admin: stack.VRATA_PG_ADMIN_PASSWORD,
	vrata_worker: stack.VRATA_PG_WORKER_PASSWORD,
};

/** Another service's role, to do what that service would do. */
export const connect = (role: keyof typeof PASSWORDS) =>
	createDatabase({
		host: stack.VRATA_DATABASE_HOST,
		port: stack.VRATA_DATABASE_PORT,
		name: stack.VRATA_DATABASE_NAME,
		user: role,
		password: PASSWORDS[role],
	});
