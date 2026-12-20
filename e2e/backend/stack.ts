// SPDX-License-Identifier: Apache-2.0
// Starts the stand-ins, the three built apps and the TLS gateway. Ctrl+C stops everything.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { Server as NetServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createAdminApi } from './admin-api.ts';
import { mail, people } from './directory.ts';
import { authUpstream, createGateway } from './gateway.ts';
import { guidePage } from './guide.ts';
import { send } from './http.ts';
import { createIdp } from './idp.ts';
import { ORIGINS, PORTS, readGenerated, TMP } from './settings.ts';
import { createValkey } from './valkey.ts';

const generated = readGenerated();
const certificate = fileURLToPath(new URL('localhost.pem', TMP));

async function listen(server: Server | NetServer, port: number) {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
}

const { publicListener, internalListener } = await createIdp();
await Promise.all([
  listen(publicListener, PORTS.idpPublic),
  listen(internalListener, PORTS.idpInternal),
  listen(createAdminApi(), PORTS.adminApi),
  listen(createValkey('vrata', generated.valkeyPassword), PORTS.valkey),
  // The newest e-mail to one address, and a page for people who try the stack by hand; also the authenticator keys of the sample people.
  listen(
    createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://mail.internal');
      const to = url.searchParams.get('to');
      if (to === null) {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(guidePage());
        return;
      }
      const link = mail.findLast((message) => message.to === to)?.link;
      const totp = people.find(({ email }) => email === to)?.totp;
      send(response, 200, { link, totp });
    }),
    PORTS.mail,
  ),
]);

const common = {
  NODE_ENV: 'production',
  NODE_EXTRA_CA_CERTS: certificate,
  NEXT_TELEMETRY_DISABLED: '1',
  VRATA_ENV: 'test',
  VRATA_PUBLIC_AUTH_URL: ORIGINS.auth,
  VRATA_PUBLIC_CONSOLE_URL: ORIGINS.console,
  VRATA_PUBLIC_DEMO_URL: ORIGINS.demo,
};
const next = fileURLToPath(
  new URL('../../apps/login/node_modules/next/dist/bin/next', import.meta.url),
);

function startApp(name: 'login' | 'console' | 'demo-rp', port: number, env: object) {
  const child = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: fileURLToPath(new URL(`../../apps/${name}`, import.meta.url)),
    // Only what a process needs, so that no real setting of this machine leaks in.
    env: { PATH: process.env['PATH'], SystemRoot: process.env['SystemRoot'], ...common, ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  child.on('exit', (code) => {
    console.error(`${name} stopped with code ${String(code)}`);
    process.exit(1);
  });
  process.on('exit', () => child.kill());
}
startApp('login', PORTS.login, {
  VRATA_IDP_INTERNAL_URL: `http://127.0.0.1:${String(PORTS.idpInternal)}`,
});
startApp('console', PORTS.console, {
  VRATA_ADMIN_API_URL: `http://127.0.0.1:${String(PORTS.adminApi)}`,
  VRATA_CONSOLE_CLIENT_SECRET: generated.consoleClientSecret,
  VRATA_CONSOLE_SESSION_KEY: generated.sessionKey,
  VRATA_VALKEY_URL: `redis://127.0.0.1:${String(PORTS.valkey)}`,
  VRATA_VALKEY_USER: 'vrata',
  VRATA_VALKEY_PASSWORD: generated.valkeyPassword,
});
startApp('demo-rp', PORTS.demo, { VRATA_DEMO_CLIENT_SECRET: generated.demoClientSecret });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0));

const tls = {
  key: readFileSync(new URL('localhost.key', TMP)),
  cert: readFileSync(certificate),
};
for (const [origin, upstream] of [
  [ORIGINS.auth, authUpstream],
  [ORIGINS.console, () => PORTS.console],
  [ORIGINS.demo, () => PORTS.demo],
] as const) {
  // Both loopback addresses: "localhost" is IPv6 for some programs and IPv4 for others.
  for (const host of ['127.0.0.1', '::1']) {
    createGateway(tls, upstream).listen(Number(new URL(origin).port), host);
  }
}

// The stack is ready when all three apps answer.
for (const port of [PORTS.login, PORTS.console, PORTS.demo]) {
  for (let ready = false; !ready;) {
    ready = await fetch(`http://127.0.0.1:${String(port)}/healthz`).then(
      (response) => response.ok,
      () => false,
    );
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
await listen(
  createServer((_request, response) => {
    send(response, 200, { status: 'ready' });
  }),
  PORTS.ready,
);
console.log(`Ready. Accounts, codes and mail: http://localhost:${String(PORTS.mail)}/`);
