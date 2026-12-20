// SPDX-License-Identifier: Apache-2.0
// TLS in front of everything, with the routes of infra/caddy/Caddyfile. It adds no security
// headers, so the tests see what the apps themselves send.
import { request as forward } from 'node:http';
import { createServer, type Server } from 'node:https';
import { PORTS } from './settings.ts';

const INTERNAL = /^\/(healthz|readyz|metrics)(\/|$)/;
const IDP_API = /^\/realms\/[^/]+\/interaction\/[^/]+\/api(\/|$)/;
const LOGIN_PAGES = /^\/realms\/[^/]+\/(interaction|account)(\/|$)/;

export function authUpstream(path: string): number {
  if (IDP_API.test(path)) return PORTS.idpPublic;
  if (LOGIN_PAGES.test(path)) return PORTS.login;
  return path.startsWith('/realms/') ? PORTS.idpPublic : PORTS.login;
}

export function createGateway(
  tls: { key: Buffer; cert: Buffer },
  upstream: (path: string) => number,
): Server {
  return createServer(tls, (request, response) => {
    const url = request.url ?? '/';
    const path = url.split('?', 1)[0] ?? '/';
    if (INTERNAL.test(path)) {
      response.writeHead(404).end();
      return;
    }
    const outgoing = forward(
      {
        host: '127.0.0.1',
        port: upstream(path),
        method: request.method,
        path: url,
        headers: {
          ...request.headers,
          'x-forwarded-for': request.socket.remoteAddress ?? '',
          'x-forwarded-host': request.headers.host ?? '',
          'x-forwarded-proto': 'https',
        },
      },
      (incoming) => {
        response.writeHead(incoming.statusCode ?? 502, incoming.headers);
        incoming.pipe(response);
      },
    );
    outgoing.on('error', () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    request.pipe(outgoing);
  });
}
