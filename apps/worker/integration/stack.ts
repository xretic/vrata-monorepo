// SPDX-License-Identifier: Apache-2.0
// The database roles as the services use them, on the PostgreSQL that `pnpm test:integration`
// started. Passwords come from the generated development secrets, as files.

import {
	defineConfig,
	filePath,
	host,
	loadConfigOrExit,
	port,
	secret,
	secretText,
	text,
	withDefault,
} from '@vrata/config';
import { loadKeyringFile } from '@vrata/crypto';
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
			VRATA_PG_IDP_PASSWORD: password(),
			VRATA_KEK_FILE: filePath(),
		},
		build: (values) => values,
	}),
);

/** The keys that the services encrypt with, to write what the idp would write. */
export const keyring = loadKeyringFile(stack.VRATA_KEK_FILE);

const PASSWORDS = {
	vrata_admin: stack.VRATA_PG_ADMIN_PASSWORD,
	vrata_idp: stack.VRATA_PG_IDP_PASSWORD,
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
