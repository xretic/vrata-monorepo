// SPDX-License-Identifier: Apache-2.0
// The SSRF-safe HTTP client (SEC-NET-01, threat model A14). Every hop is prechecked
// (policy.ts); every DNS answer is judged inside the `lookup` Node uses to connect, so the
// checked addresses are the ones connected to and a name cannot rebind in between. Node calls
// `lookup` only for names: IP literals were judged by the precheck.

import { lookup as systemLookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { allPublic, precheckUrl, type DestinationOptions, type PrecheckResult } from './policy.js';

export interface ResolvedAddress {
  readonly address: string;
  readonly family: number;
}

/** Resolves a host name to every address it has. Tests inject one; production uses the OS. */
export type Resolver = (hostname: string) => Promise<readonly ResolvedAddress[]>;

export interface EgressClientOptions extends DestinationOptions {
  /** From @vrata/config (`VRATA_ENV`); the development host lists are refused in production. */
  readonly environment: 'development' | 'test' | 'production';
  readonly resolve?: Resolver;
  /** No bytes for this long, connecting included: timeout. Default 3 s. */
  readonly idleTimeoutMs?: number;
  /** Whole request, every redirect included. Default 10 s. */
  readonly totalTimeoutMs?: number;
  /** Largest response body read. Default 1 MiB. */
  readonly maxResponseBytes?: number;
}

interface RequestCommon {
  readonly headers?: Readonly<Record<string, string>>;
  /** Media types the caller can handle; any other answer is `unexpected_content_type`. */
  readonly accept?: readonly string[];
}

/**
 * GET follows redirects and has no body. POST (webhooks) has a body and is never redirected:
 * a 3xx comes back as `bad_status`, so the body only ever reaches the URL the caller named.
 */
export type EgressRequest = RequestCommon &
  ({ readonly method?: 'GET' } | { readonly method: 'POST'; readonly body?: string | Uint8Array });

export interface EgressResponse {
  readonly status: number;
  /** Lower-case names; repeated headers joined with `, `. */
  readonly headers: Readonly<Record<string, string>>;
  /** Exactly as received: never decompressed (responses with a content-encoding are refused). */
  readonly body: Uint8Array;
}

export type EgressError =
  | 'invalid_url'
  | 'blocked_destination'
  | 'timeout'
  | 'too_large'
  | 'too_many_redirects'
  | 'bad_status'
  | 'unexpected_content_type'
  | 'network_error';

/** Failures carry no URL and no upstream text: callers may log them as they are. */
export type EgressResult =
  | { readonly ok: true; readonly response: EgressResponse }
  | { readonly ok: false; readonly error: EgressError; readonly status?: number };

export interface EgressClient {
  request(url: string | URL, init?: EgressRequest): Promise<EgressResult>;
}

const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
/** Set by the client, never by the caller: Host follows the checked destination. */
const RESERVED_HEADERS = [
  'host',
  'accept-encoding',
  'connection',
  'content-length',
  'transfer-encoding',
];
const USER_AGENT = 'Vrata';

interface Settings {
  readonly options: Required<DestinationOptions>;
  readonly resolve: Resolver;
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
  readonly maxResponseBytes: number;
}

export function createEgressClient(options: EgressClientOptions): EgressClient {
  // Copied and frozen: a list changed after this check could not slip hosts into production.
  const allowHttpHosts = Object.freeze([...(options.allowHttpHosts ?? [])]);
  const trustedPrivateHosts = Object.freeze([...(options.trustedPrivateHosts ?? [])]);
  if (
    options.environment === 'production' &&
    allowHttpHosts.length + trustedPrivateHosts.length > 0
  ) {
    throw new Error(
      'egress: allowHttpHosts and trustedPrivateHosts are for development and test only',
    );
  }
  const settings: Settings = {
    options: { allowHttpHosts, trustedPrivateHosts },
    resolve: options.resolve ?? systemResolve,
    idleTimeoutMs: options.idleTimeoutMs ?? 3_000,
    totalTimeoutMs: options.totalTimeoutMs ?? 10_000,
    maxResponseBytes: options.maxResponseBytes ?? 1024 * 1024,
  };
  return { request: (url, init = {}) => send(url, init, settings) };
}

function systemResolve(hostname: string): Promise<readonly ResolvedAddress[]> {
  return systemLookup(hostname, { all: true, order: 'verbatim' });
}

async function send(
  input: string | URL,
  init: EgressRequest,
  settings: Settings,
): Promise<EgressResult> {
  const deadline = Date.now() + settings.totalTimeoutMs;
  let url: string | URL = input;
  let headers = callerHeaders(init.headers);
  for (let hop = 0; ; hop++) {
    const checked: PrecheckResult = precheckUrl(url, settings.options);
    if (!checked.ok) return checked;
    const { destination } = checked;
    const exchanged = await exchange(destination, init, headers, settings, deadline);
    if (!('status' in exchanged)) return exchanged;
    if (!REDIRECT_STATUSES.has(exchanged.status)) return accept(exchanged, init.accept);

    if (init.method === 'POST') return badStatus(exchanged.status);
    if (hop === MAX_REDIRECTS) return { ok: false, error: 'too_many_redirects' };
    const next = redirectTarget(destination.url, exchanged.headers['location']);
    if (!next.ok) return next.error === 'bad_status' ? badStatus(exchanged.status) : next;
    // RFC 9110 §15.4: a new origin gets none of the caller's headers, credentials or not
    // (Authorization, Cookie, API keys, signatures).
    if (next.url.origin !== destination.url.origin) headers = {};
    url = next.url;
  }
}

/**
 * Where a redirect may go: resolved against the current URL, never from https to http. The
 * target is then prechecked like the first URL, and its DNS answer judged at connect time.
 */
export function redirectTarget(
  current: URL,
  location: string | undefined,
):
  | { readonly ok: true; readonly url: URL }
  | { readonly ok: false; readonly error: 'bad_status' | 'invalid_url' | 'blocked_destination' } {
  if (location === undefined) return { ok: false, error: 'bad_status' };
  const url = URL.parse(location, current);
  if (url === null) return { ok: false, error: 'invalid_url' };
  if (current.protocol === 'https:' && url.protocol !== 'https:') {
    return { ok: false, error: 'blocked_destination' };
  }
  return { ok: true, url };
}

function accept(response: EgressResponse, mediaTypes: readonly string[] | undefined): EgressResult {
  if (response.status < 200 || response.status > 299) return badStatus(response.status);
  // identity was asked for; a compressed body would be a decompression bomb for a later caller.
  const encoding = (response.headers['content-encoding'] ?? 'identity').trim().toLowerCase();
  const contentType = (response.headers['content-type'] ?? '')
    .replace(/;.*$/s, '')
    .trim()
    .toLowerCase();
  const wanted = mediaTypes?.map((type) => type.toLowerCase());
  if (encoding !== 'identity' || (wanted !== undefined && !wanted.includes(contentType))) {
    return { ok: false, error: 'unexpected_content_type' };
  }
  return { ok: true, response };
}

function badStatus(status: number): EgressResult {
  return { ok: false, error: 'bad_status', status };
}

class BlockedAddressError extends Error {
  constructor() {
    super('blocked destination');
  }
}

/**
 * The `lookup` given to Node: resolves, then refuses the whole answer if any address is not
 * public (unless the host is trusted for development). Node connects only to what this returns.
 * Whatever happens, `callback` is called exactly once.
 */
export function guardedLookup(resolve: Resolver, trusted: boolean): LookupFunction {
  return (hostname, options, callback) => {
    void resolve(hostname)
      .then((addresses) => verdict(addresses, trusted))
      .catch((error: unknown) => new Error('lookup failed', { cause: error }))
      .then((answer) => {
        if (answer instanceof Error) {
          callback(answer, '', 0);
        } else if (options.all === true) {
          callback(null, [...answer]);
        } else {
          callback(null, answer[0].address, answer[0].family);
        }
      });
  };
}

type Answer = readonly [ResolvedAddress, ...ResolvedAddress[]];

function verdict(addresses: readonly ResolvedAddress[], trusted: boolean): Answer | Error {
  const list = addresses.map(({ address, family }) => ({ address, family }));
  const [first, ...rest] = list;
  if (first === undefined) return new Error('no address for host');
  if (!trusted && !allPublic(list.map(({ address }) => address))) return new BlockedAddressError();
  return [first, ...rest];
}

async function exchange(
  destination: Extract<PrecheckResult, { ok: true }>['destination'],
  init: EgressRequest,
  headers: Readonly<Record<string, string>>,
  settings: Settings,
  deadline: number,
): Promise<EgressResponse | { readonly ok: false; readonly error: EgressError }> {
  const deadlineSignal = AbortSignal.timeout(Math.max(deadline - Date.now(), 0));
  const idle = { expired: false };
  try {
    const response = await open(destination, init, headers, settings, deadlineSignal, idle);
    const status = Number(response.statusCode);
    const received = flatten(response.headers);
    if (REDIRECT_STATUSES.has(status)) {
      // Only Location matters; the body is not read.
      response.destroy();
      return { status, headers: received, body: new Uint8Array() };
    }
    if (Number(received['content-length']) > settings.maxResponseBytes) {
      response.destroy();
      return { ok: false, error: 'too_large' };
    }
    const body = await read(response, settings.maxResponseBytes);
    if (body === undefined) return { ok: false, error: 'too_large' };
    return { status, headers: received, body };
  } catch (error) {
    if (error instanceof BlockedAddressError) return { ok: false, error: 'blocked_destination' };
    // An idle socket is destroyed by `open`; what the body stream then throws is Node's own
    // ECONNRESET, hence the flag rather than the error's type.
    if (idle.expired || deadlineSignal.aborted) return { ok: false, error: 'timeout' };
    return { ok: false, error: 'network_error' };
  }
}

function open(
  destination: Extract<PrecheckResult, { ok: true }>['destination'],
  init: EgressRequest,
  headers: Readonly<Record<string, string>>,
  settings: Settings,
  signal: AbortSignal,
  idle: { expired: boolean },
): Promise<IncomingMessage> {
  const { url, host, trusted } = destination;
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const request = send(
      {
        protocol: url.protocol,
        hostname: host,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: init.method ?? 'GET',
        headers: {
          ...headers,
          'accept-encoding': 'identity',
          'user-agent': USER_AGENT,
          ...(init.accept === undefined ? {} : { accept: init.accept.join(', ') }),
        },
        // A fresh agent per hop: no keep-alive socket is shared between a trusted and an
        // untrusted hop, and no process-wide proxy (NODE_USE_ENV_PROXY) resolves names for us.
        agent: false,
        lookup: guardedLookup(settings.resolve, trusted),
        timeout: settings.idleTimeoutMs,
        signal,
      },
      resolve,
    );
    request.on('timeout', () => {
      idle.expired = true;
      request.destroy();
    });
    request.on('error', reject);
    request.end(init.method === 'POST' ? init.body : undefined);
  });
}

/** The body, or undefined once it grows past the limit (the stream is destroyed then). */
async function read(response: IncomingMessage, limit: number): Promise<Uint8Array | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) {
      response.destroy();
      return undefined;
    }
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function flatten(headers: IncomingMessage['headers']): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name, [value].flat().join(', ')]),
  );
}

function callerHeaders(
  headers: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers ?? {})
      .map(([name, value]) => [name.toLowerCase(), value] as const)
      .filter(([name]) => !RESERVED_HEADERS.includes(name)),
  );
}
