// SPDX-License-Identifier: Apache-2.0
// A local HTTP server on 127.0.0.1 stands in for upstreams. Hostnames under `.test` resolve
// through an injected resolver; the client used for "happy path" tests allows exactly
// 127.0.0.1 and plain http for those hosts. No test touches the network.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createEgressClient,
  type EgressClient,
  type EgressResult,
  type Resolver,
} from './client.js';

function parsed(result: EgressResult): unknown {
  return result.ok
    ? (JSON.parse(new TextDecoder().decode(result.response.body)) as unknown)
    : undefined;
}

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;
const routes = new Map<string, Handler>();
let server: Server;
let port: number;

const dns: Record<string, readonly string[]> = {
  'idp.test': ['127.0.0.1'],
  'other.test': ['127.0.0.1'],
  'evil.test': ['10.0.0.1'],
  'metadata.test': ['169.254.169.254'],
  'mixed.test': ['127.0.0.1', '10.0.0.1'],
  'empty.test': [],
  // Nothing listens on ::1: the first address is refused.
  'dual.test': ['::1', '127.0.0.1'],
};
const resolve: Resolver = vi.fn((hostname: string) => {
  const addresses = dns[hostname];
  return addresses === undefined
    ? Promise.reject(Object.assign(new Error('not found'), { code: 'ENOTFOUND' }))
    : Promise.resolve(addresses);
});

let client: EgressClient;
let strict: EgressClient;
const at = (host: string, path: string) => `http://${host}:${String(port)}${path}`;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
    req.on('end', () => {
      const handler = routes.get(new URL(req.url ?? '/', 'http://x').pathname);
      if (handler === undefined) {
        res.writeHead(404).end();
        return;
      }
      handler(req, res, body);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
  const common = {
    resolve,
    allowHttpHosts: [
      'idp.test',
      'other.test',
      'evil.test',
      'metadata.test',
      'mixed.test',
      'empty.test',
      'missing.test',
      'dual.test',
    ],
  };
  client = createEgressClient({
    environment: 'test',
    ...common,
    allowedPrivateAddresses: ['127.0.0.1'],
    timeoutMs: 500,
  });
  strict = createEgressClient({ environment: 'test', ...common });

  routes.set('/json', (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end('{"ok":true}');
  });
  routes.set('/echo', (req, res, body) => {
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        method: req.method,
        host: req.headers.host,
        authorization: req.headers.authorization ?? null,
        cookie: req.headers.cookie ?? null,
        apiKey: req.headers['x-api-key'] ?? null,
        accept: req.headers.accept ?? null,
        contentType: req.headers['content-type'] ?? null,
        body,
      }),
    );
  });
  routes.set('/to-evil', (_req, res) =>
    res.writeHead(302, { location: at('evil.test', '/json') }).end(),
  );
  routes.set('/to-metadata-ip', (_req, res) =>
    res.writeHead(301, { location: 'http://169.254.169.254/latest/meta-data/' }).end(),
  );
  routes.set('/to-other', (_req, res) =>
    res.writeHead(307, { location: at('other.test', '/echo') }).end(),
  );
  routes.set('/to-same', (_req, res) => res.writeHead(307, { location: '/echo' }).end());
  routes.set('/see-other', (_req, res) => res.writeHead(303, { location: '/echo' }).end());
  routes.set('/found', (_req, res) => res.writeHead(302, { location: '/echo' }).end());
  routes.set('/loop', (_req, res) => res.writeHead(302, { location: '/loop' }).end());
  routes.set('/bad-location', (_req, res) => res.writeHead(302, { location: 'http://[::1' }).end());
  routes.set('/big-declared', (_req, res) => {
    res.writeHead(200, { 'content-length': String(2 * 1024 * 1024) });
    res.end(Buffer.alloc(16));
  });
  routes.set('/big-streamed', (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    for (let i = 0; i < 40; i += 1) res.write(Buffer.alloc(32 * 1024, 97));
    res.end();
  });
  routes.set('/slow', (_req, res) => {
    setTimeout(() => res.writeHead(200).end('late'), 2_000).unref();
  });
  routes.set('/error', (_req, res) => res.writeHead(500).end('boom'));
  routes.set('/html', (_req, res) =>
    res.writeHead(200, { 'content-type': 'text/html' }).end('<p>'),
  );
  routes.set('/no-type', (_req, res) => res.writeHead(200).end('x'));
  routes.set('/multi', (_req, res) => {
    res.setHeader('x-many', ['a', 'b']);
    res.writeHead(200).end();
  });
});

afterAll(async () => {
  await client.close();
  await strict.close();
  await new Promise((done) => server.close(done));
});

describe('egress client', () => {
  it('fetches from an allowed destination', async () => {
    const result = await client.request(at('idp.test', '/json'), { accept: ['application/json'] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.response.status).toBe(200);
    expect(new TextDecoder().decode(result.response.body)).toBe('{"ok":true}');
    expect(result.response.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(result.response.url).toBe(at('idp.test', '/json'));
  });

  it('SEC-NET-01: connects to the address its own resolver checked (no second DNS lookup)', async () => {
    // idp.test does not exist in real DNS: reaching the server proves the checked address was used.
    vi.mocked(resolve).mockClear();
    const result = await client.request(at('idp.test', '/echo'));
    expect(result.ok).toBe(true);
    expect(resolve).toHaveBeenCalledWith('idp.test');
  });

  it('tries the next checked address when the first one is unreachable', async () => {
    const dual = createEgressClient({
      environment: 'test',
      resolve,
      allowHttpHosts: ['dual.test'],
      allowedPrivateAddresses: ['::1', '127.0.0.1'],
    });
    const result = await dual.request(at('dual.test', '/json'));
    expect(result).toMatchObject({ ok: true, response: { status: 200 } });
    await dual.close();
  });

  it('sends a POST body and headers', async () => {
    const result = await client.request(at('idp.test', '/echo'), {
      method: 'POST',
      headers: { 'content-type': 'text/plain', authorization: 'Bearer test-only' },
      body: 'hello',
    });
    expect(result.ok && JSON.parse(new TextDecoder().decode(result.response.body))).toMatchObject({
      method: 'POST',
      body: 'hello',
      authorization: 'Bearer test-only',
    });
  });

  it('joins repeated response headers', async () => {
    const result = await client.request(at('idp.test', '/multi'));
    expect(result.ok && result.response.headers['x-many']).toBe('a, b');
  });
});

describe('SEC-NET-01: blocked destinations', () => {
  it.each([
    'https://127.0.0.1/',
    'https://127.1/',
    'https://0x7f.0.0.1/',
    'https://0177.0.0.1/',
    'https://2130706433/',
    'https://[::1]/',
    'https://[::ffff:127.0.0.1]/',
    'https://[::ffff:7f00:1]/',
    'https://169.254.169.254/latest/meta-data/',
    'https://[fd00:ec2::254]/',
    'https://0.0.0.0/',
    'https://10.0.0.1/',
    'https://192.168.1.1/',
  ])('refuses the IP literal %s without connecting', async (url) => {
    vi.mocked(resolve).mockClear();
    expect(await strict.request(url)).toEqual({ ok: false, error: 'blocked_destination' });
    expect(resolve).not.toHaveBeenCalled();
  });

  it.each(['evil.test', 'metadata.test', 'mixed.test', 'empty.test'])(
    'refuses a hostname that resolves to a non-public address (%s)',
    async (host) => {
      expect(await strict.request(at(host, '/json'))).toEqual({
        ok: false,
        error: 'blocked_destination',
      });
    },
  );

  it('refuses 127.0.0.1 through a hostname unless that exact address is allowed', async () => {
    expect((await strict.request(at('idp.test', '/json'))).ok).toBe(false);
    expect((await client.request(at('idp.test', '/json'))).ok).toBe(true);
  });

  it.each(['ftp://idp.test/', 'file:///etc/passwd', 'http://public.example/', 'gopher://x/'])(
    'refuses scheme or plain http to a host not allow-listed: %s',
    async (url) => {
      expect(await client.request(url)).toEqual({ ok: false, error: 'blocked_destination' });
    },
  );

  it('refuses URLs with credentials and malformed URLs', async () => {
    expect(await client.request('https://user:pw@idp.test/')).toEqual({
      ok: false,
      error: 'invalid_url',
    });
    expect(await client.request('not a url')).toEqual({ ok: false, error: 'invalid_url' });
  });

  it('re-checks every redirect: to a private hostname', async () => {
    expect(await client.request(at('idp.test', '/to-evil'))).toEqual({
      ok: false,
      error: 'blocked_destination',
    });
  });

  it('re-checks every redirect: to the metadata IP', async () => {
    expect(await client.request(at('idp.test', '/to-metadata-ip'))).toEqual({
      ok: false,
      error: 'blocked_destination',
    });
  });
});

describe('redirects', () => {
  it('follows up to 3 redirects, then stops', async () => {
    expect(await client.request(at('idp.test', '/loop'))).toEqual({
      ok: false,
      error: 'too_many_redirects',
    });
  });

  it('keeps credentials on the same origin', async () => {
    const result = await client.request(at('idp.test', '/to-same'), {
      headers: { authorization: 'Bearer test-only', cookie: 'a=b' },
    });
    const echoed = parsed(result);
    expect(echoed).toMatchObject({ authorization: 'Bearer test-only', cookie: 'a=b' });
  });

  it('SEC-NET-01: drops credentials when the origin changes', async () => {
    const result = await client.request(at('idp.test', '/to-other'), {
      headers: { Authorization: 'Bearer test-only', Cookie: 'a=b', 'x-keep': '1' },
    });
    const echoed = parsed(result);
    expect(echoed).toMatchObject({
      host: `other.test:${String(port)}`,
      authorization: null,
      cookie: null,
    });
    expect(result.ok && result.response.url).toBe(at('other.test', '/echo'));
  });

  it('SEC-NET-01: drops every header it does not know to be harmless when the origin changes', async () => {
    const result = await client.request(at('idp.test', '/to-other'), {
      headers: { 'X-Api-Key': 'test-only', Accept: 'application/json' },
    });
    expect(parsed(result)).toMatchObject({ apiKey: null, accept: 'application/json' });
  });

  it('SEC-NET-01: never repeats a POST body to another origin', async () => {
    const result = await client.request(at('idp.test', '/to-other'), {
      method: 'POST',
      body: 'client_secret=test-only',
    });
    expect(result).toEqual({ ok: false, error: 'blocked_destination' });
  });

  it('turns POST into GET after 303 and after 302', async () => {
    for (const path of ['/see-other', '/found']) {
      const result = await client.request(at('idp.test', path), {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'x',
      });
      const echoed = parsed(result);
      expect(echoed).toMatchObject({ method: 'GET', body: '', contentType: null });
    }
  });

  it('keeps POST and its body across 307', async () => {
    const result = await client.request(at('idp.test', '/to-same'), { method: 'POST', body: 'x' });
    const echoed = parsed(result);
    expect(echoed).toMatchObject({ method: 'POST', body: 'x' });
  });

  it('reports a malformed Location as invalid_url', async () => {
    expect(await client.request(at('idp.test', '/bad-location'))).toEqual({
      ok: false,
      error: 'invalid_url',
    });
  });
});

describe('limits and response checks', () => {
  it('refuses a response whose declared length is over the limit', async () => {
    expect(await client.request(at('idp.test', '/big-declared'))).toEqual({
      ok: false,
      error: 'too_large',
    });
  });

  it('stops reading a streamed response at the limit', async () => {
    expect(await client.request(at('idp.test', '/big-streamed'), { maxBytes: 64 * 1024 })).toEqual({
      ok: false,
      error: 'too_large',
    });
  });

  it('times out', async () => {
    expect(await client.request(at('idp.test', '/slow'), { timeoutMs: 100 })).toEqual({
      ok: false,
      error: 'timeout',
    });
  });

  it('reports non-2xx as bad_status with the status', async () => {
    expect(await client.request(at('idp.test', '/error'))).toEqual({
      ok: false,
      error: 'bad_status',
      status: 500,
    });
    expect(await client.request(at('idp.test', '/missing'))).toEqual({
      ok: false,
      error: 'bad_status',
      status: 404,
    });
  });

  it('enforces the allowed content types', async () => {
    for (const path of ['/html', '/no-type']) {
      expect(await client.request(at('idp.test', path), { accept: ['application/json'] })).toEqual({
        ok: false,
        error: 'bad_content_type',
        status: 200,
      });
    }
  });

  it('reports DNS failures and refused connections as network_error', async () => {
    expect(await client.request(at('missing.test', '/json'))).toEqual({
      ok: false,
      error: 'network_error',
    });
    const closed = createServer();
    await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done));
    const closedPort = (closed.address() as AddressInfo).port;
    await new Promise((done) => closed.close(done));
    expect(await client.request(`http://idp.test:${String(closedPort)}/`)).toEqual({
      ok: false,
      error: 'network_error',
    });
  });
});

describe('SEC-NET-01: production', () => {
  it.each([{ allowHttpHosts: ['idp.test'] }, { allowedPrivateAddresses: ['127.0.0.1'] }])(
    'refuses holes for local servers (%j)',
    (hole) => {
      expect(() => createEgressClient({ environment: 'production', ...hole })).toThrow(
        'for development and tests only',
      );
    },
  );
});
