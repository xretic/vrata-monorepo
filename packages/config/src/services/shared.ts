// SPDX-License-Identifier: Apache-2.0
// Field groups shared by several services. Variable names match compose.apps.yaml and
// compose.prod.yaml.

import { isIP } from 'node:net';
import {
	filePath,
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
import type { VrataEnv } from '../fields.js';
import type { ConfigProblem } from '../load.js';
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

/** Where uploaded pictures are kept (ADR-0025). */
export const storageFields = {
	/** `local`: a folder that idp and admin-api share. `s3`: Amazon S3 or a server with the same protocol. */
	VRATA_STORAGE: withDefault(oneOf(['local', 's3']), 'local'),
	VRATA_STORAGE_DIR: withDefault(filePath(), '/data/media'),
	VRATA_S3_BUCKET: optional(text('a bucket name')),
	VRATA_S3_REGION: optional(text('a region such as eu-central-1')),
	/** Only for another server than Amazon's. */
	VRATA_S3_ENDPOINT: optional(serviceUrl(['https:', 'http:'])),
	VRATA_S3_ACCESS_KEY_ID: optional(text('an access key ID')),
	VRATA_S3_SECRET_ACCESS_KEY: optional(secret(secretText(MIN_PASSWORD_LENGTH))),
};

export type StorageConfig =
	| { readonly kind: 'local'; readonly directory: string }
	| {
			readonly kind: 's3';
			readonly bucket: string;
			readonly region: string;
			readonly endpoint: string | undefined;
			readonly accessKeyId: string;
			readonly secretAccessKey: Secret;
	  };

interface StorageValues {
	readonly VRATA_STORAGE: 'local' | 's3';
	readonly VRATA_STORAGE_DIR: string;
	readonly VRATA_S3_BUCKET: string | undefined;
	readonly VRATA_S3_REGION: string | undefined;
	readonly VRATA_S3_ENDPOINT: string | undefined;
	readonly VRATA_S3_ACCESS_KEY_ID: string | undefined;
	readonly VRATA_S3_SECRET_ACCESS_KEY: Secret | undefined;
}

/** Bucket and region become part of a host name and a path. */
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z0-9-]{1,40}$/;

export function checkStorage(values: StorageValues, vrataEnv: VrataEnv): ConfigProblem[] {
	if (values.VRATA_STORAGE === 'local') return [];
	const missing = (
		[
			'VRATA_S3_BUCKET',
			'VRATA_S3_REGION',
			'VRATA_S3_ACCESS_KEY_ID',
			'VRATA_S3_SECRET_ACCESS_KEY',
		] as const
	)
		.filter((variable) => values[variable] === undefined)
		.map((variable) => ({ variable, message: 'is required with VRATA_STORAGE=s3' }));
	const problems: ConfigProblem[] = [...missing];
	if (values.VRATA_S3_BUCKET !== undefined && !BUCKET.test(values.VRATA_S3_BUCKET))
		problems.push({ variable: 'VRATA_S3_BUCKET', message: 'must be a bucket name' });
	else if (values.VRATA_S3_BUCKET?.includes('.') === true && !values.VRATA_S3_ENDPOINT)
		// It is then part of the host name, and the certificate of Amazon covers one label there.
		problems.push({
			variable: 'VRATA_S3_BUCKET',
			message: 'must have no dots without VRATA_S3_ENDPOINT',
		});
	if (values.VRATA_S3_REGION !== undefined && !REGION.test(values.VRATA_S3_REGION))
		problems.push({ variable: 'VRATA_S3_REGION', message: 'must be a region' });
	if (values.VRATA_S3_ENDPOINT?.startsWith('http:') === true) {
		// The egress guard opens exact addresses, not names that may point anywhere, and none in production.
		const local = isIP(new URL(values.VRATA_S3_ENDPOINT).hostname) === 4;
		if (vrataEnv === 'production' || !local)
			problems.push({
				variable: 'VRATA_S3_ENDPOINT',
				message: 'must use https (http with an IPv4 address only in development)',
			});
	}
	return problems;
}

/** After `checkStorage`, which has reported what is missing. */
export function buildStorage(values: StorageValues): StorageConfig {
	const {
		VRATA_S3_BUCKET: bucket,
		VRATA_S3_REGION: region,
		VRATA_S3_ACCESS_KEY_ID: accessKeyId,
		VRATA_S3_SECRET_ACCESS_KEY: secretAccessKey,
	} = values;
	if (
		values.VRATA_STORAGE === 'local' ||
		bucket === undefined ||
		region === undefined ||
		accessKeyId === undefined ||
		secretAccessKey === undefined
	)
		return { kind: 'local', directory: values.VRATA_STORAGE_DIR };
	return {
		kind: 's3',
		bucket,
		region,
		endpoint: values.VRATA_S3_ENDPOINT,
		accessKeyId,
		secretAccessKey,
	};
}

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
