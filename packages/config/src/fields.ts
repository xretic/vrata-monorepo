// SPDX-License-Identifier: Apache-2.0
// Field builders: how one environment variable is supplied, validated and parsed.
// Problem messages come from `expected` only, never from the parser, so they can never echo a
// value (SEC-DATA-03).

import { BlockList, isIP } from 'node:net';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { Secret } from './secret.js';

export const VRATA_ENVS = ['development', 'test', 'production'] as const;
export type VrataEnv = (typeof VRATA_ENVS)[number];

export interface FieldContext {
	readonly vrataEnv: VrataEnv;
}

/**
 * `inline`: the value is the variable itself.
 * `secret`: the value comes from `X_FILE` (a file path); the inline `X` form is accepted outside
 * production only (SEC-DATA-04).
 */
export type FieldSource = 'inline' | 'secret';

export interface Field<T> {
	readonly source: FieldSource;
	/** What a valid value looks like. Shown in problems; never contains a value. */
	readonly expected: string;
	readonly required: boolean;
	/** Raw value used when the variable is unset. */
	readonly defaultValue: string | undefined;
	/** Public-facing name: reserved and local hosts are refused in production. */
	readonly publicName: boolean;
	/** Parsed value, or `undefined` when the raw value is invalid. */
	readonly parse: (raw: string, context: FieldContext) => T | undefined;
}

function field<T>(
	expected: string,
	parse: (raw: string, context: FieldContext) => T | undefined,
	publicName = false,
): Field<T> {
	return {
		source: 'inline',
		expected,
		required: true,
		defaultValue: undefined,
		publicName,
		parse,
	};
}

function fromZod<T>(schema: z.ZodType<T>, raw: string): T | undefined {
	const result = schema.safeParse(raw);
	return result.success ? result.data : undefined;
}

// --- modifiers ---------------------------------------------------------------------------

/** The variable may be unset; the value is then `undefined`. */
export function optional<T>(base: Field<T>): Field<T | undefined> {
	return { ...base, required: false };
}

/** The variable may be unset; `raw` is then parsed instead. */
export function withDefault<T>(base: Field<T>, raw: string): Field<T> {
	return { ...base, required: false, defaultValue: raw };
}

/** Supplied through `X_FILE` (inline `X` outside production only); parsed into a `Secret`. */
export function secret(base: Field<string>): Field<Secret> {
	return {
		...base,
		source: 'secret',
		parse: (raw, context) => {
			const value = base.parse(raw, context);
			return value === undefined ? undefined : new Secret(value);
		},
	};
}

// --- simple values -----------------------------------------------------------------------

export function text(expected = 'a non-empty value'): Field<string> {
	return field(expected, (raw) => fromZod(z.string().min(1), raw));
}

/** A secret with a minimum length; combine with `secret()`. */
export function secretText(minLength: number): Field<string> {
	return field(`at least ${String(minLength)} characters`, (raw) =>
		fromZod(z.string().min(minLength), raw),
	);
}

/**
 * 256-bit keys as `openssl rand -base64 32` prints them, one per line and newest first, so that a
 * key can be replaced while the old one still opens what it sealed.
 */
export function secretKeys(): Field<readonly Secret[]> {
	return {
		...field('one or more lines of 32 bytes in base64', (raw) => {
			const lines = raw.split(/\r?\n/).map((line) => line.trim());
			return lines.every(isKey) ? lines.map((line) => new Secret(line)) : undefined;
		}),
		source: 'secret',
	};
}

function isKey(raw: string): boolean {
	const bytes = Buffer.from(raw, 'base64');
	// Node ignores characters outside the alphabet, so the value must encode back to itself. One
	// repeated byte is a placeholder, not a key.
	return (
		bytes.length === 32 &&
		bytes.toString('base64') === raw &&
		!bytes.every((byte) => byte === bytes[0])
	);
}

/** Several secrets, one per line (for example key lists, newest first). */
export function secretLines(minLength: number): Field<readonly Secret[]> {
	return {
		...field(`one or more lines of at least ${String(minLength)} characters`, (raw) => {
			const lines = raw.split(/\r?\n/).map((line) => line.trim());
			if (lines.length === 0 || lines.some((line) => line.length < minLength))
				return undefined;
			return lines.map((line) => new Secret(line));
		}),
		source: 'secret',
	};
}

export function port(): Field<number> {
	return field('a port number from 1 to 65535', (raw) =>
		fromZod(
			z
				.string()
				.regex(/^[0-9]{1,5}$/)
				.transform(Number)
				.pipe(z.number().int().min(1).max(65535)),
			raw,
		),
	);
}

export function oneOf<const T extends readonly [string, ...string[]]>(values: T): Field<T[number]> {
	return field(`one of: ${values.join(', ')}`, (raw) => fromZod(z.enum(values), raw));
}

const HOSTNAME =
	/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

/** A host name or IP address (no scheme, port or path). */
export function host(): Field<string> {
	return field('a host name or IP address', (raw) =>
		HOSTNAME.test(raw) || isIP(raw) !== 0 ? raw : undefined,
	);
}

/** A file path; absolute in production. The file is not read here. */
export function filePath(): Field<string> {
	return field('a file path (absolute in production)', (raw, { vrataEnv }) =>
		vrataEnv === 'production' && !isAbsolute(raw) ? undefined : raw,
	);
}

// --- URLs --------------------------------------------------------------------------------

function parseUrl(raw: string): URL | undefined {
	return URL.canParse(raw) ? new URL(raw) : undefined;
}

function isLocalHost(hostname: string): boolean {
	return hostname === 'localhost' || hostname.endsWith('.localhost');
}

/** https, or http for localhost names outside production. */
function hasSafeScheme(url: URL, vrataEnv: VrataEnv): boolean {
	if (url.protocol === 'https:') return true;
	return url.protocol === 'http:' && vrataEnv !== 'production' && isLocalHost(url.hostname);
}

/**
 * A public origin such as `https://auth.acme.com`: written exactly as the browser's origin (no
 * path, query, fragment, credentials, default port or trailing slash, lower-case host).
 * The issuer is derived from it (ADR-0010), so it must be stable and unambiguous.
 */
export function publicOrigin(): Field<string> {
	return field(
		'an https origin without path, query or trailing slash (http://localhost forms only in development)',
		(raw, { vrataEnv }) => {
			const url = parseUrl(raw);
			if (url?.origin !== raw || !hasSafeScheme(url, vrataEnv)) {
				return undefined;
			}
			return url.origin;
		},
		true,
	);
}

/** An absolute https URL with a path and no query, fragment, credentials or trailing slash. */
export function issuerUrl(): Field<string> {
	return field(
		'an https URL without query, fragment or trailing slash (http://localhost forms only in development)',
		(raw, { vrataEnv }) => {
			const url = parseUrl(raw);
			if (url === undefined || !hasSafeScheme(url, vrataEnv)) return undefined;
			if (
				url.username !== '' ||
				url.password !== '' ||
				url.search !== '' ||
				url.hash !== ''
			) {
				return undefined;
			}
			if (url.href !== raw || raw.endsWith('/')) return undefined;
			return url.href;
		},
		true,
	);
}

/** A page people open in the browser: an https address, also with a query, without credentials. */
export function pageUrl(): Field<string> {
	return field(
		'an https address of a page (http://localhost forms only in development)',
		(raw, { vrataEnv }) => {
			const url = parseUrl(raw);
			if (url === undefined || !hasSafeScheme(url, vrataEnv)) return undefined;
			return url.username === '' && url.password === '' ? url.href : undefined;
		},
		true,
	);
}

/**
 * A URL of an internal service (Valkey, OTLP collector) with one of the given schemes.
 * Credentials in the URL are refused: they belong in a `*_FILE` secret.
 */
export function serviceUrl(protocols: readonly string[]): Field<string> {
	const schemes = protocols.map((protocol) => `${protocol}//`).join(' or ');
	return field(`a ${schemes} URL without credentials, query or fragment`, (raw) => {
		const url = parseUrl(raw);
		if (url === undefined || !protocols.includes(url.protocol)) return undefined;
		if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
			return undefined;
		}
		return raw;
	});
}

// --- network -----------------------------------------------------------------------------

/**
 * Shortest accepted prefix for a trusted-proxy range, in both IP versions. `/8` still covers a
 * whole private network (`10.0.0.0/8`, `fd00::/8`); anything broader starts to cover the public
 * internet, and a few such ranges (`0.0.0.0/1,128.0.0.0/1`) add up to "trust everyone".
 */
const MIN_PROXY_PREFIX = 8;

/** Every IPv4 address written as IPv6 (`::ffff:a.b.c.d`): 96 bits, then the IPv4 address. */
const MAPPED_IPV4_BITS = 96;
const mappedIpv4 = new BlockList();
mappedIpv4.addSubnet('::ffff:0:0', MAPPED_IPV4_BITS, 'ipv6');

function isCidr(entry: string): boolean {
	const [address, prefix, ...rest] = entry.split('/');
	if (address === undefined || prefix === undefined || rest.length > 0) return false;
	if (!/^[0-9]{1,3}$/.test(prefix)) return false;
	const version = isIP(address);
	const bits = Number(prefix);
	if (version === 4) return bits >= MIN_PROXY_PREFIX && bits <= 32;
	if (version === 6) {
		// `::ffff:0:0/96` matches every IPv4 client, so the limit counts from the IPv4 part.
		const least = mappedIpv4.check(address, 'ipv6')
			? MAPPED_IPV4_BITS + MIN_PROXY_PREFIX
			: MIN_PROXY_PREFIX;
		return bits >= least && bits <= 128;
	}
	return false;
}

/**
 * Comma-separated CIDR ranges of trusted reverse proxies. Ranges broader than `/8` (including
 * `/0`, trust everyone) are refused: they would let any client forge forwarded headers.
 */
export function cidrList(): Field<readonly string[]> {
	return field('comma-separated CIDR ranges such as 10.0.0.10/32 (/8 or narrower)', (raw) => {
		const entries = raw.split(',').map((entry) => entry.trim());
		return entries.every((entry) => isCidr(entry)) ? entries : undefined;
	});
}

// --- e-mail ------------------------------------------------------------------------------

const ADDRESS = /^[^\s@<>"]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i;
const NAMED_ADDRESS = /^[^<>"\r\n]+<([^<>\s]+)>$/;

/** A sender: `no-reply@acme.com` or `Acme <no-reply@acme.com>`. */
export function mailbox(): Field<string> {
	return field(
		'an e-mail address or "Name <address>"',
		(raw) => {
			const address = NAMED_ADDRESS.exec(raw)?.[1] ?? raw;
			return ADDRESS.test(address) ? raw : undefined;
		},
		true,
	);
}
