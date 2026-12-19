// SPDX-License-Identifier: Apache-2.0
// Container health check (compose.apps.yaml). Caddy answers 404 for /healthz on every public
// host, so only Docker reaches it (docs/architecture/routing-and-origins.md).

export const dynamic = 'force-dynamic';

export function GET(): Response {
  return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
}
