// SPDX-License-Identifier: Apache-2.0
import {
  createServer,
  setGlobalProxyFromEnv,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createEgressClient,
  guardedLookup,
  redirectTarget,
  type EgressClientOptions,
  type ResolvedAddress,
  type Resolver,
} from './client.js';

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

interface TestServer {
  readonly port: number;
  readonly requests: IncomingMessage[];
  /** CONNECT requests: what an HTTPS proxy would receive. */
  readonly tunnels: IncomingMessage[];
  close(): Promise<void>;
}

const servers: TestServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function serve(handler: Handler): Promise<TestServer> {
  const requests: IncomingMessage[] = [];
  const tunnels: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    requests.push(request);
    handler(request, response);
  });
  server.on('connect', (request: IncomingMessage, socket: { destroy(): void }) => {
    tunnels.push(request);
    socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const testServer: TestServer = {
    port: (server.address() as AddressInfo).port,
    requests,
    tunnels,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
  servers.push(testServer);
  return testServer;
}

const json: Handler = (request, response) => {
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify({ method: request.method, headers: request.headers }));
};

// Test DNS: names map to fixed answers, so no test depends on the machine's resolver.
const ANSWERS: Readonly<Record<string, readonly string[]>> = {
  localhost: ['127.0.0.1'],
  'second.localhost': ['127.0.0.1'],
  'mixed.example': ['8.8.8.8', '10.0.0.1'],
  'rebind.example': ['127.0.0.1'],
};
/** Every name asked for, in order: proves a name is resolved once per connection. */
const lookups: string[] = [];
const resolve: Resolver = (host) => {
  lookups.push(host);
  return Promise.resolve(
    (ANSWERS[host] ?? []).map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
  );
};

// localhost is trusted (it stands in for an internal test upstream); the other names are not.
const hosts: EgressClientOptions = {
  environment: 'test',
  allowHttpHosts: [
    'localhost',
    'second.localhost',
    'nowhere.localhost',
    'mixed.example',
    'rebind.example',
    '127.0.0.1',
  ],
  trustedPrivateHosts: ['localhost', 'second.localhost', 'nowhere.localhost'],
};
const options: EgressClientOptions = { ...hosts, resolve };
const client = createEgressClient(options);
const text = (body: Uint8Array) => new TextDecoder().decode(body);

describe('egress client', () => {
  it('returns status, headers and body, and sends no compression or caller Host', async () => {
    const server = await serve(json);
    const result = await client.request(`http://localhost:${String(server.port)}/a?b=c`, {
      headers: { 'Accept-Encoding': 'gzip', Host: 'internal.example', 'X-Trace': '1' },
      accept: ['application/json'],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.response.status).toBe(200);
    expect(result.response.headers['content-type']).toBe('application/json; charset=utf-8');
    const echoed = JSON.parse(text(result.response.body)) as { headers: Record<string, string> };
    expect(echoed.headers).toMatchObject({
      'accept-encoding': 'identity',
      accept: 'application/json',
      host: `localhost:${String(server.port)}`,
      'x-trace': '1',
    });
    expect(server.requests[0]?.url).toBe('/a?b=c');
  });

  it('SEC-NET-01: refuses a DNS answer that contains a private address, before connecting', async () => {
    const result = await client.request('http://mixed.example/');
    expect(result).toEqual({ ok: false, error: 'blocked_destination' });
  });

  it('SEC-NET-01: resolves a name exactly once, at connect time, so it cannot rebind', async () => {
    const server = await serve(json);
    lookups.length = 0;
    const result = await client.request(`http://rebind.example:${String(server.port)}/`);

    expect(result).toEqual({ ok: false, error: 'blocked_destination' });
    expect(server.requests).toHaveLength(0);
    // A second resolution (a check before connecting, then Node's own) would be the
    // time-of-check/time-of-use gap that DNS rebinding uses.
    expect(lookups).toEqual(['rebind.example']);
  });

  it('SEC-NET-01: refuses a redirect to a private address or a rebinding name', async () => {
    const internal = await serve(json);
    for (const target of [
      `http://127.0.0.1:${String(internal.port)}/secret`,
      `http://rebind.example:${String(internal.port)}/secret`,
    ]) {
      const front = await serve((_request, response) => {
        response.writeHead(302, { location: target }).end();
      });
      const result = await client.request(`http://localhost:${String(front.port)}/`);
      expect(result, target).toEqual({ ok: false, error: 'blocked_destination' });
    }
    expect(internal.requests).toHaveLength(0);
  });

  it('SEC-NET-01: sends none of the caller headers once a redirect leaves the origin', async () => {
    const other = await serve(json);
    const front = await serve((request, response) => {
      const location =
        request.url === '/same' ? '/echo' : `http://second.localhost:${String(other.port)}/echo`;
      if (request.url === '/echo') {
        json(request, response);
        return;
      }
      response.writeHead(307, { location }).end();
    });
    const credentials = {
      Authorization: 'Bearer test-only',
      Cookie: 'session=test-only',
      'X-Api-Key': 'test-only',
    };

    const same = await client.request(`http://localhost:${String(front.port)}/same`, {
      headers: credentials,
    });
    const cross = await client.request(`http://localhost:${String(front.port)}/cross`, {
      headers: credentials,
    });

    const headersOf = (result: typeof same) =>
      result.ok ? (JSON.parse(text(result.response.body)) as { headers: object }).headers : {};
    expect(headersOf(same)).toMatchObject({
      authorization: 'Bearer test-only',
      cookie: 'session=test-only',
      'x-api-key': 'test-only',
    });
    for (const name of ['authorization', 'cookie', 'x-api-key']) {
      expect(headersOf(cross), name).not.toHaveProperty(name);
    }
  });

  it('follows at most 3 redirects', async () => {
    const loop = await serve((_request, response) => {
      response.writeHead(302, { location: '/again' }).end();
    });
    const result = await client.request(`http://localhost:${String(loop.port)}/`);

    expect(result).toEqual({ ok: false, error: 'too_many_redirects' });
    expect(loop.requests).toHaveLength(4);
  });

  it('does not follow redirects for POST, and sends the body', async () => {
    const server = await serve((request, response) => {
      if (request.url === '/moved') {
        response.writeHead(307, { location: '/hook' }).end();
        return;
      }
      let size = 0;
      request.on('data', (chunk: Buffer) => (size += chunk.length));
      request.on('end', () => response.end(String(size)));
    });
    const base = `http://localhost:${String(server.port)}`;

    const posted = await client.request(`${base}/hook`, { method: 'POST', body: '{"event":"x"}' });
    expect(posted.ok && text(posted.response.body)).toBe('13');
    expect(await client.request(`${base}/moved`, { method: 'POST', body: 'x' })).toEqual({
      ok: false,
      error: 'bad_status',
      status: 307,
    });
  });

  it('reports a non-2xx status and a redirect without Location as bad_status', async () => {
    const server = await serve((request, response) => {
      if (request.url === '/broken') {
        response.writeHead(302, { location: 'http://[::1' }).end();
        return;
      }
      response.writeHead(request.url === '/gone' ? 302 : 500).end('detail of the upstream error');
    });
    const base = `http://localhost:${String(server.port)}`;

    expect(await client.request(`${base}/fail`)).toEqual({
      ok: false,
      error: 'bad_status',
      status: 500,
    });
    expect(await client.request(`${base}/gone`)).toEqual({
      ok: false,
      error: 'bad_status',
      status: 302,
    });
    expect(await client.request(`${base}/broken`)).toEqual({ ok: false, error: 'invalid_url' });
  });

  it('refuses a content type the caller did not ask for, and any compressed body', async () => {
    const server = await serve((request, response) => {
      if (request.url === '/html') response.setHeader('content-type', 'text/html');
      if (request.url === '/gzip') {
        // identity was asked for; a body we never decode could be a decompression bomb later.
        response.setHeader('content-type', 'application/json');
        response.setHeader('content-encoding', 'gzip');
      }
      response.end('<p>');
    });
    const base = `http://localhost:${String(server.port)}`;
    for (const path of ['/html', '/none', '/gzip']) {
      expect(
        await client.request(`${base}${path}`, { accept: ['application/json'] }),
        path,
      ).toEqual({
        ok: false,
        error: 'unexpected_content_type',
      });
    }
  });

  it('stops reading at the size limit, with or without Content-Length', async () => {
    const server = await serve((request, response) => {
      if (request.url === '/declared') {
        response.writeHead(200, { 'content-length': '100' }).end('x'.repeat(100));
        return;
      }
      response.write('x'.repeat(8));
      response.write('x'.repeat(8));
      response.end();
    });
    const small = createEgressClient({ ...options, maxResponseBytes: 10 });
    const base = `http://localhost:${String(server.port)}`;

    expect(await small.request(`${base}/declared`)).toEqual({ ok: false, error: 'too_large' });
    expect(await small.request(`${base}/streamed`)).toEqual({ ok: false, error: 'too_large' });
  });

  it('times out a silent server, one that stalls after its headers, and one that never finishes', async () => {
    const silent = await serve(() => undefined);
    const stalled = await serve((_request, response) => {
      response.writeHead(200, { 'content-length': '10' });
      response.write('x');
    });
    const trickle = await serve((_request, response) => {
      response.writeHead(200);
      const timer = setInterval(() => {
        response.write('x');
      }, 20);
      response.on('close', () => {
        clearInterval(timer);
      });
    });
    const idle = createEgressClient({ ...options, idleTimeoutMs: 100 });
    const total = createEgressClient({ ...options, idleTimeoutMs: 1_000, totalTimeoutMs: 200 });

    for (const server of [silent, stalled]) {
      expect(await idle.request(`http://localhost:${String(server.port)}/`)).toEqual({
        ok: false,
        error: 'timeout',
      });
    }
    expect(await total.request(`http://localhost:${String(trickle.port)}/`)).toEqual({
      ok: false,
      error: 'timeout',
    });
  });

  it('reports connection, TLS and DNS failures as network_error', async () => {
    const plain = await serve(json);
    const closed = await serve(json);
    await closed.close();

    // https to a plain HTTP server: the TLS handshake fails.
    expect(await client.request(`https://localhost:${String(plain.port)}/`)).toEqual({
      ok: false,
      error: 'network_error',
    });
    expect(await client.request(`http://localhost:${String(closed.port)}/`)).toEqual({
      ok: false,
      error: 'network_error',
    });
    expect(await client.request('http://nowhere.localhost/')).toEqual({
      ok: false,
      error: 'network_error',
    });
  });

  it('passes on the precheck verdict for bad URLs', async () => {
    expect(await client.request('ftp://example.com/')).toEqual({ ok: false, error: 'invalid_url' });
    expect(await client.request('https://169.254.169.254/')).toEqual({
      ok: false,
      error: 'blocked_destination',
    });
  });

  it('SEC-NET-01: ignores a process-wide HTTP or HTTPS proxy, which would resolve names itself', async () => {
    const server = await serve(json);
    const proxy = await serve(json);
    const proxyUrl = `http://127.0.0.1:${String(proxy.port)}`;
    const restore = setGlobalProxyFromEnv({ HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl });
    try {
      const plain = await client.request(`http://localhost:${String(server.port)}/`);
      // https to the plain server fails its handshake; what matters is that it went direct.
      const tls = await client.request(`https://localhost:${String(server.port)}/`);
      expect(plain.ok).toBe(true);
      expect(tls).toEqual({ ok: false, error: 'network_error' });
    } finally {
      restore();
    }
    expect(server.requests).toHaveLength(1);
    expect(proxy.requests).toHaveLength(0);
    expect(proxy.tunnels).toHaveLength(0);
  });

  it('uses the system resolver by default', async () => {
    const server = await serve(json);
    const result = await createEgressClient(hosts).request(
      `http://localhost:${String(server.port)}/`,
    );
    expect(result.ok).toBe(true);
  });

  it('SEC-NET-01: refuses the development host lists in production', () => {
    expect(() =>
      createEgressClient({ environment: 'production', trustedPrivateHosts: ['auth.localhost'] }),
    ).toThrow(/development and test only/);
    expect(() =>
      createEgressClient({ environment: 'production', allowHttpHosts: ['mail.localhost'] }),
    ).toThrow(/development and test only/);
    expect(() => createEgressClient({ environment: 'production' })).not.toThrow();
  });

  it('SEC-NET-01: keeps its own copy of the host lists, so changing them later changes nothing', async () => {
    const server = await serve(json);
    const allowHttpHosts: string[] = [];
    const trustedPrivateHosts: string[] = [];
    const production = createEgressClient({
      environment: 'production',
      allowHttpHosts,
      trustedPrivateHosts,
      resolve,
    });
    allowHttpHosts.push('localhost');
    trustedPrivateHosts.push('localhost');

    expect(await production.request(`http://localhost:${String(server.port)}/`)).toEqual({
      ok: false,
      error: 'invalid_url',
    });
    expect(server.requests).toHaveLength(0);
  });
});

describe('redirectTarget', () => {
  const from = new URL('https://idp.example/a/b');

  it('resolves relative locations against the current URL', () => {
    expect(redirectTarget(from, 'c?d=1')).toEqual({
      ok: true,
      url: new URL('https://idp.example/a/c?d=1'),
    });
  });

  it('SEC-NET-01: refuses a redirect from https to http', () => {
    expect(redirectTarget(from, 'http://idp.example/')).toEqual({
      ok: false,
      error: 'blocked_destination',
    });
  });

  it('refuses a missing or unparsable Location', () => {
    expect(redirectTarget(from, undefined)).toEqual({ ok: false, error: 'bad_status' });
    expect(redirectTarget(from, 'https://[::1')).toEqual({ ok: false, error: 'invalid_url' });
  });
});

describe('guardedLookup', () => {
  const lookup = (trusted: boolean, all: boolean, host: string) =>
    new Promise<unknown>((done) => {
      guardedLookup(resolve, trusted)(host, { all }, (error, address, family) => {
        done(error === null ? { address, family } : { error: error.message });
      });
    });

  it('answers in both shapes Node asks for', async () => {
    expect(await lookup(true, true, 'localhost')).toEqual({
      address: [{ address: '127.0.0.1', family: 4 }],
      family: undefined,
    });
    expect(await lookup(true, false, 'localhost')).toEqual({ address: '127.0.0.1', family: 4 });
  });

  it('SEC-NET-01: refuses a private answer unless the host is trusted, and an empty answer always', async () => {
    expect(await lookup(false, true, 'localhost')).toEqual({ error: 'blocked destination' });
    expect(await lookup(true, true, 'nowhere.example')).toEqual({ error: 'no address for host' });
  });

  it('turns a resolver failure into a lookup error', async () => {
    const failure = new Error('ENOTFOUND x.example');
    const error = await new Promise<Error | null>((done) => {
      guardedLookup(() => Promise.reject(failure), false)('x.example', { all: true }, done);
    });
    expect(error).toMatchObject({ message: 'lookup failed', cause: failure });
  });

  it('turns a malformed resolver answer into a lookup error instead of an unhandled rejection', async () => {
    const malformed: Resolver = () => Promise.resolve(JSON.parse('null') as ResolvedAddress[]);
    const error = await new Promise<Error | null>((done) => {
      guardedLookup(malformed, true)('x.example', { all: true }, done);
    });
    expect(error?.message).toBe('lookup failed');
  });
});
