// SPDX-License-Identifier: Apache-2.0
// SSRF-safe outbound HTTP (SEC-NET-01). Every connection goes through `guardedLookup`: the
// client resolves the host itself, refuses the connection if any resolved address is not public,
// and hands exactly the checked address to the socket, so DNS cannot change between check and
// connect (rebinding). IP-literal hosts never reach a lookup, so they are checked up front.
// Redirects are followed by hand, re-checking every hop.

import { lookup as dnsLookup } from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import { Agent, request, type Dispatcher } from 'undici';
import { isPublicAddress } from './ranges.js';

export type EgressError =
  | 'invalid_url'
  | 'blocked_destination'
  | 'too_many_redirects'
  | 'timeout'
  | 'too_large'
  | 'bad_status'
  | 'bad_content_type'
  | 'network_error';

export interface EgressResponse {
  readonly status: number;
  /** Lower-case header names; repeated headers joined with ", ". */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array;
  /** Final URL after redirects. */
  readonly url: string;
}

export type EgressResult =
  | { readonly ok: true; readonly response: EgressResponse }
  | { readonly ok: false; readonly error: EgressError; readonly status?: number };

export interface EgressRequest {
  readonly method?: 'GET' | 'POST';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array;
  /** Allowed response media types (`application/json`, …); any when omitted. */
  readonly accept?: readonly string[];
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
}

export type Resolver = (hostname: string) => Promise<readonly string[]>;

export interface EgressOptions {
  /** VRATA_ENV. The two lists below open holes for local servers and are refused in production. */
  readonly environment: 'development' | 'test' | 'production';
  /** DNS resolution; defaults to the system resolver (all addresses). Injected in tests. */
  readonly resolve?: Resolver;
  /** Hosts that may be called over plain `http:` (development only). */
  readonly allowHttpHosts?: readonly string[];
  /** Exact non-public addresses that may be reached (development and tests only). */
  readonly allowedPrivateAddresses?: readonly string[];
  readonly connectTimeoutMs?: number;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
}

export interface EgressClient {
  request(url: string, init?: EgressRequest): Promise<EgressResult>;
  close(): Promise<void>;
}

export const EGRESS_DEFAULTS = Object.freeze({
  connectTimeoutMs: 3_000,
  timeoutMs: 10_000,
  maxBytes: 1_048_576,
  maxRedirects: 3,
});

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/**
 * All that is sent to another origin after a redirect. An allow-list: credentials also travel in
 * headers this package cannot know (`x-api-key`, `private-token`, webhook signatures).
 */
const CROSS_ORIGIN_HEADERS = ['accept', 'accept-language', 'user-agent'];
/** Describe a body, so they go when it does. */
const BODY_HEADERS = ['content-type', 'content-length', 'content-encoding'];
const BLOCKED = 'EGRESS_BLOCKED';

class Failure extends Error {
  constructor(
    readonly error: EgressError,
    readonly status?: number,
  ) {
    super(error);
  }
}

const systemResolver: Resolver = async (hostname) =>
  (await dnsLookup(hostname, { all: true, order: 'verbatim' })).map((entry) => entry.address);

export function createEgressClient(options: EgressOptions): EgressClient {
  const holes = [...(options.allowHttpHosts ?? []), ...(options.allowedPrivateAddresses ?? [])];
  if (options.environment === 'production' && holes.length > 0) {
    throw new Error(
      'egress: allowHttpHosts and allowedPrivateAddresses are for development and tests only',
    );
  }
  const resolve = options.resolve ?? systemResolver;
  const httpHosts = new Set(options.allowHttpHosts ?? []);
  const privateAllowed = new Set(options.allowedPrivateAddresses ?? []);
  const timeoutMs = options.timeoutMs ?? EGRESS_DEFAULTS.timeoutMs;
  const maxBytes = options.maxBytes ?? EGRESS_DEFAULTS.maxBytes;
  const allowed = (address: string) => isPublicAddress(address) || privateAllowed.has(address);

  const guardedLookup: LookupFunction = (hostname, lookupOptions, callback) => {
    resolve(hostname).then(
      (addresses) => {
        // Refuse if *any* address is not allowed: a mixed answer is a rebinding attempt.
        const [first] = addresses;
        if (first === undefined || !addresses.every(allowed)) {
          callback(Object.assign(new Error('blocked destination'), { code: BLOCKED }), '');
          return;
        }
        // All of them were checked, so the socket may try each: a host whose first address is an
        // unreachable IPv6 one still answers over IPv4.
        const entries = addresses.map((address): LookupAddress => ({
          address,
          family: isIP(address),
        }));
        if (lookupOptions.all === true) callback(null, entries);
        else callback(null, first, isIP(first));
      },
      (error: unknown) => {
        callback(error instanceof Error ? error : new Error('lookup failed'), '');
      },
    );
  };

  const agent = new Agent({
    connect: {
      lookup: guardedLookup,
      timeout: options.connectTimeoutMs ?? EGRESS_DEFAULTS.connectTimeoutMs,
    },
    headersTimeout: timeoutMs,
    bodyTimeout: timeoutMs,
  });

  /** Scheme and IP-literal checks; hostnames are checked by guardedLookup on connect. */
  function checkDestination(url: URL): void {
    if (url.username !== '' || url.password !== '') throw new Failure('invalid_url');
    const secure = url.protocol === 'https:';
    if (!secure && !(url.protocol === 'http:' && httpHosts.has(url.hostname))) {
      throw new Failure('blocked_destination');
    }
    // The WHATWG parser already turned decimal, octal, hex and short IPv4 forms into dotted
    // quads, and brackets IPv6 literals.
    const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
    if (isIP(host) !== 0 && !allowed(host)) throw new Failure('blocked_destination');
  }

  async function readBody(body: Dispatcher.ResponseData['body'], limit: number) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of body) {
      const bytes = chunk as Buffer;
      size += bytes.length;
      if (size > limit) {
        body.destroy();
        throw new Failure('too_large');
      }
      chunks.push(bytes);
    }
    return new Uint8Array(Buffer.concat(chunks));
  }

  async function send(target: string, init: EgressRequest): Promise<EgressResponse> {
    const limit = init.maxBytes ?? maxBytes;
    const signal = AbortSignal.timeout(init.timeoutMs ?? timeoutMs);
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      throw new Failure('invalid_url');
    }
    const origin = url.origin;
    let method = init.method ?? 'GET';
    let body = init.body;
    let headers: Record<string, string> = { ...init.headers };

    for (let hop = 0; ; hop += 1) {
      checkDestination(url);
      const response = await request(url, {
        method,
        headers,
        signal,
        dispatcher: agent,
        ...(body === undefined ? {} : { body }),
      });
      const location = response.headers['location'];
      if (REDIRECTS.has(response.statusCode) && typeof location === 'string') {
        await response.body.dump();
        if (hop >= EGRESS_DEFAULTS.maxRedirects) throw new Failure('too_many_redirects');
        try {
          url = new URL(location, url);
        } catch {
          throw new Failure('invalid_url');
        }
        if (response.statusCode === 303 || (method === 'POST' && response.statusCode <= 302)) {
          method = 'GET';
          body = undefined;
          headers = withHeaders(headers, (name) => !BODY_HEADERS.includes(name));
        }
        if (url.origin !== origin) {
          // 307 and 308 repeat the request, body included (a token request carries a secret):
          // only the origin the caller named may see it.
          if (method !== 'GET' || body !== undefined) throw new Failure('blocked_destination');
          headers = withHeaders(headers, (name) => CROSS_ORIGIN_HEADERS.includes(name));
        }
        continue;
      }

      const declared = Number(response.headers['content-length'] ?? 0);
      if (declared > limit) {
        response.body.destroy();
        throw new Failure('too_large');
      }
      if (response.statusCode < 200 || response.statusCode > 299) {
        await response.body.dump();
        throw new Failure('bad_status', response.statusCode);
      }
      const flat = flattenHeaders(response.headers);
      if (init.accept !== undefined) {
        const media = (flat['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
        if (!init.accept.includes(media)) {
          await response.body.dump();
          throw new Failure('bad_content_type', response.statusCode);
        }
      }
      return {
        status: response.statusCode,
        headers: flat,
        body: await readBody(response.body, limit),
        url: url.toString(),
      };
    }
  }

  return {
    async request(target, init = {}) {
      try {
        return { ok: true, response: await send(target, init) };
      } catch (error: unknown) {
        return { ok: false, ...classify(error) };
      }
    },
    close: () => agent.close(),
  };
}

function withHeaders(
  headers: Readonly<Record<string, string>>,
  keep: (lowerCaseName: string) => boolean,
): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => keep(name.toLowerCase())));
}

function flattenHeaders(headers: Dispatcher.ResponseData['headers']): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined)
      flat[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return flat;
}

function classify(error: unknown): { error: EgressError; status?: number } {
  if (error instanceof Failure) {
    return error.status === undefined
      ? { error: error.error }
      : { error: error.error, status: error.status };
  }
  const codes = errorCodes(error);
  if (codes.includes(BLOCKED)) return { error: 'blocked_destination' };
  if (
    codes.some((code) =>
      [
        'UND_ERR_CONNECT_TIMEOUT',
        'UND_ERR_HEADERS_TIMEOUT',
        'UND_ERR_BODY_TIMEOUT',
        'TimeoutError',
        'AbortError',
      ].includes(code),
    )
  ) {
    return { error: 'timeout' };
  }
  return { error: 'network_error' };
}

/** Codes and names along the `cause` chain (undici wraps socket errors). */
function errorCodes(error: unknown): string[] {
  const codes: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    const code = (current as NodeJS.ErrnoException).code;
    if (typeof code === 'string') codes.push(code);
    codes.push(current.name);
    current = current.cause;
  }
  return codes;
}
