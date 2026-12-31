// SPDX-License-Identifier: Apache-2.0
import { isIP } from 'node:net';
import {
	mailbox,
	optional,
	port,
	publicOrigin,
	secret,
	secretText,
	serviceUrl,
	withDefault,
} from '../fields.js';
import type { VrataEnv } from '../fields.js';
import { defineConfig } from '../load.js';
import type { Secret } from '../secret.js';
import {
	buildDatabase,
	buildRuntime,
	buildValkey,
	databaseFields,
	publicAuthUrlField,
	runtimeFields,
	valkeyFields,
	type DatabaseConfig,
	type RuntimeConfig,
	type ValkeyConfig,
} from './shared.js';

/** Who delivers e-mails (ADR-0020). */
export interface MailConfig {
	/** Sender. Its domain must be verified at Resend. */
	readonly from: string;
	readonly provider:
		| { readonly kind: 'resend'; readonly apiKey: Secret }
		/** Development and tests: keeps every mail, delivers none. */
		| { readonly kind: 'mailpit'; readonly url: string };
}

export interface WorkerConfig extends RuntimeConfig {
	readonly vrataEnv: VrataEnv;
	/** Base of every link in e-mails; never taken from job or event data (apps/worker/AGENTS.md). */
	readonly publicAuthUrl: string;
	/** Where people answer invitations to an organization. */
	readonly publicConsoleUrl: string;
	readonly port: number;
	readonly database: DatabaseConfig;
	readonly valkey: ValkeyConfig;
	readonly mail: MailConfig;
}

/** Where `docker compose up -d` publishes Mailpit. */
const LOCAL_MAILPIT = 'http://127.0.0.1:8025';

export const workerConfig = defineConfig({
	service: 'worker',
	fields: {
		...runtimeFields,
		...publicAuthUrlField,
		VRATA_PUBLIC_CONSOLE_URL: publicOrigin(),
		PORT: withDefault(port(), '3002'),
		...databaseFields,
		...valkeyFields,
		/** Required in production; elsewhere Mailpit is used without it. */
		VRATA_RESEND_API_KEY: optional(secret(secretText(16))),
		VRATA_MAILPIT_URL: optional(serviceUrl(['http:'])),
		VRATA_MAIL_FROM: mailbox(),
	},
	check: (values, { vrataEnv }) => {
		const problems = [];
		if (vrataEnv === 'production') {
			if (values.VRATA_RESEND_API_KEY === undefined) {
				problems.push({
					variable: 'VRATA_RESEND_API_KEY (or VRATA_RESEND_API_KEY_FILE)',
					message: 'is required',
				});
			}
			if (values.VRATA_MAILPIT_URL !== undefined) {
				problems.push({
					variable: 'VRATA_MAILPIT_URL',
					message: 'is for development only: Mailpit delivers nothing',
				});
			}
		} else if (
			values.VRATA_MAILPIT_URL !== undefined &&
			isIP(new URL(values.VRATA_MAILPIT_URL).hostname) !== 4
		) {
			// The egress guard opens exact addresses, not names that may point anywhere.
			problems.push({
				variable: 'VRATA_MAILPIT_URL',
				message: 'must contain an IPv4 address, not a name',
			});
		}
		return problems;
	},
	build: (values, { vrataEnv }): WorkerConfig => ({
		vrataEnv,
		...buildRuntime(values),
		publicAuthUrl: values.VRATA_PUBLIC_AUTH_URL,
		publicConsoleUrl: values.VRATA_PUBLIC_CONSOLE_URL,
		port: values.PORT,
		database: buildDatabase(values),
		valkey: buildValkey(values),
		mail: {
			from: values.VRATA_MAIL_FROM,
			provider:
				values.VRATA_RESEND_API_KEY === undefined
					? { kind: 'mailpit', url: values.VRATA_MAILPIT_URL ?? LOCAL_MAILPIT }
					: { kind: 'resend', apiKey: values.VRATA_RESEND_API_KEY },
		},
	}),
});
