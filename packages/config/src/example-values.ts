// SPDX-License-Identifier: Apache-2.0
// SEC-DATA-04: production refuses values copied from the example configuration.

/**
 * Placeholder words used in `.env.example` and documentation. Matched case-insensitively
 * anywhere in a value, so `change-me-please` and `CHANGEME` are caught too.
 */
const PLACEHOLDER =
  /change[-_ ]?me|replace[-_ ]?me|placeholder|not[-_ ]a[-_ ]secret|insecure|example[-_ ]?(?:secret|password|key|token)/i;

/** True when the value contains a placeholder word from the example configuration. */
export function containsPlaceholder(value: string): boolean {
  return PLACEHOLDER.test(value);
}

/** Top-level names reserved for documentation, testing and local use (RFC 2606, RFC 6761). */
const RESERVED_TLDS = ['test', 'example', 'invalid', 'localhost'];
const RESERVED_DOMAINS = ['example.com', 'example.net', 'example.org'];
const HOST_TOKEN = /[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?/gi;
const LOOPBACK_V4 = /^127(?:\.\d{1,3}){3}$/;

function isReservedHost(host: string): boolean {
  const name = host.toLowerCase();
  if (name === 'localhost' || LOOPBACK_V4.test(name)) return true;
  if (RESERVED_TLDS.some((tld) => name.endsWith(`.${tld}`))) return true;
  return RESERVED_DOMAINS.some((domain) => name === domain || name.endsWith(`.${domain}`));
}

/**
 * True when the value names a reserved or local host: `example.com`, `*.test`, `*.example`,
 * `*.invalid`, `localhost`, `*.localhost` or `127.x.x.x`. Used for public-facing values (issuer
 * origin, console URL, mail sender), which must name the real deployment in production.
 */
export function containsReservedName(value: string): boolean {
  const tokens = value.match(HOST_TOKEN) ?? [];
  return tokens.some((token) => isReservedHost(token)) || value.includes('[::1]');
}
