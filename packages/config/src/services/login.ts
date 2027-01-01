// SPDX-License-Identifier: Apache-2.0
// `@vrata/config/login`: server side of the login app. No secrets in Phase 1 (ADR-0013).
import { publicOrigin, serviceUrl } from '../fields.js';
import { defineConfig } from '../load.js';

export interface LoginConfig {
	/** Our own origin, shared with the idp (ADR-0008); writes must come from it. */
	readonly publicAuthUrl: string;
	/** Where people go when they are done: these pages serve the console alone (ADR-0023). */
	readonly publicConsoleUrl: string;
	/** The idp's internal listener (SEC-NET-02). */
	readonly idpInternalUrl: string;
}

export const loginConfig = defineConfig({
	service: 'login',
	fields: {
		VRATA_PUBLIC_AUTH_URL: publicOrigin(),
		VRATA_PUBLIC_CONSOLE_URL: publicOrigin(),
		VRATA_IDP_INTERNAL_URL: serviceUrl(['http:', 'https:']),
	},
	build: (values): LoginConfig => ({
		publicAuthUrl: values.VRATA_PUBLIC_AUTH_URL,
		publicConsoleUrl: values.VRATA_PUBLIC_CONSOLE_URL,
		idpInternalUrl: values.VRATA_IDP_INTERNAL_URL,
	}),
});

export { loadConfigOrExit, loadConfigOrThrow } from '../load.js';
