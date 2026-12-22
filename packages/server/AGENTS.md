# packages/server 🔴

Shared NestJS/Fastify runtime for `idp`, `admin-api` and `worker` (task B0.4b). It carries the
idp's HTTP hardening, so it is red zone: every change needs the lead maintainer's review.

## Public API

- `createServiceApp(module, { trustedProxyCidrs, bodyLimitBytes?, routePrefix?, configure? }, logger)`:
  one Nest app on Fastify, initialised but not listening. `configure(fastify)` adds hooks after
  the hardening hooks and before body parsing (the idp mounts `oidc-provider` there). Applies:
  - framework logs through the redacting pino logger (SEC-DATA-03);
  - a global exception filter that returns `{ "error": "<code>" }` and nothing else;
  - helmet headers (SEC-WEB-02): HSTS 2 years with preload, CSP `default-src 'none'` with
    `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, COOP/CORP `same-origin`,
    `X-Frame-Options: DENY`;
  - `Cache-Control: no-store` on every response (SEC-WEB-03);
  - request context (`request_id`) and one log line per response with the route template only.
- `HealthModule.forRoot(contributors)`: `/healthz` (liveness, no dependencies), `/readyz`
  (`health.contributor@1` checks with a 2 s timeout; 503 when any is down; names and statuses
  only; `dependencyCheck(name, ping)` builds a contributor), `/metrics` (Prometheus text from the service's telemetry). Mount it **only** on a listener
  the edge cannot reach (SEC-NET-02).
- `runService({ service, proc, start })`: config (or exit 1), logger, telemetry, start (or log a
  fatal line and exit 1), SIGTERM/SIGINT handling with a 10 s upper bound.
- `nodeProcess(() => loadConfigOrExit(spec))`, `installShutdown`, `onceStop`, `PublicRoute`.

## Rules

- No business logic and no database access here: only process and HTTP plumbing.
- Never read `process.env` (the config loader is injected) and never use `node:crypto`.
- Request IDs are random (`randomToken`), so one ID means one request across restarts and
  replicas; the audit trail stores them. An ID sent by the client is never used.
