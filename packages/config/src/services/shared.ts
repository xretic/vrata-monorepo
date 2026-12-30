// SPDX-License-Identifier: Apache-2.0
// Field groups shared by several services. Variable names match compose.apps.yaml and
// compose.prod.yaml.

import {
	host,
	oneOf,
	optional,
	port,
	publicOrigin,
	secret,
	secretText,
	serviceUrl,
	text,
	withDefault,
} from '../fields.js';
import type { Secret } from '../secret.js';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Minimum length of service passwords. Generated dev secrets are 43 characters. */
const MIN_PASSWORD_LENGTH = 16;

export const runtimeFields = {
	LOG_LEVEL: withDefault(oneOf(LOG_LEVELS), 'info'),
	/** OTLP collector; telemetry is off when unset (packages/logger/AGENTS.md). */
	OTEL_EXPORTER_OTLP_ENDPOINT: optional(serviceUrl(['http:', 'https:'])),
};

export const publicAuthUrlField = {
	/** Base of every issuer: `${VRATA_PUBLIC_AUTH_URL}/realms/{realm}` (ADR-0010). */
	VRATA_PUBLIC_AUTH_URL: publicOrigin(),
};

export const consoleRegistrationField = {
	/**
	 * Who may open an account for the console (ADR-0024): people whom an organization invited, or anybody. With
	 * `open` everybody who has an account may also create organizations.
	 */
	VRATA_CONSOLE_REGISTRATION: withDefault(oneOf(['invited', 'open']), 'invited'),
};
export type ConsoleRegistration = 'invited' | 'open';

export const databaseFields = {
	VRATA_DATABASE_HOST: host(),
	VRATA_DATABASE_PORT: withDefault(port(), '5432'),
	VRATA_DATABASE_NAME: text('a database name'),
	/** Each service has its own least-privilege role (SEC-DATA-02). */
	VRATA_DATABASE_USER: text('a database role name'),
	VRATA_DATABASE_PASSWORD: secret(secretText(MIN_PASSWORD_LENGTH)),
};

export const valkeyFields = {
	VRATA_VALKEY_URL: serviceUrl(['redis:', 'rediss:']),
	VRATA_VALKEY_USER: text('a Valkey ACL user name'),
	VRATA_VALKEY_PASSWORD: secret(secretText(MIN_PASSWORD_LENGTH)),
};

export interface RuntimeConfig {
	readonly logLevel: LogLevel;
	readonly otlpEndpoint: string | undefined;
}

export interface DatabaseConfig {
	readonly host: string;
	readonly port: number;
	readonly name: string;
	readonly user: string;
	readonly password: Secret;
}

export interface ValkeyConfig {
	readonly url: string;
	readonly user: string;
	readonly password: Secret;
}

export function buildRuntime(values: {
	readonly LOG_LEVEL: LogLevel;
	readonly OTEL_EXPORTER_OTLP_ENDPOINT: string | undefined;
}): RuntimeConfig {
	return { logLevel: values.LOG_LEVEL, otlpEndpoint: values.OTEL_EXPORTER_OTLP_ENDPOINT };
}

export function buildDatabase(values: {
	readonly VRATA_DATABASE_HOST: string;
	readonly VRATA_DATABASE_PORT: number;
	readonly VRATA_DATABASE_NAME: string;
	readonly VRATA_DATABASE_USER: string;
	readonly VRATA_DATABASE_PASSWORD: Secret;
}): DatabaseConfig {
	return {
		host: values.VRATA_DATABASE_HOST,
		port: values.VRATA_DATABASE_PORT,
		name: values.VRATA_DATABASE_NAME,
		user: values.VRATA_DATABASE_USER,
		password: values.VRATA_DATABASE_PASSWORD,
	};
}

export function buildValkey(values: {
	readonly VRATA_VALKEY_URL: string;
	readonly VRATA_VALKEY_USER: string;
	readonly VRATA_VALKEY_PASSWORD: Secret;
}): ValkeyConfig {
	return {
		url: values.VRATA_VALKEY_URL,
		user: values.VRATA_VALKEY_USER,
		password: values.VRATA_VALKEY_PASSWORD,
	};
}
