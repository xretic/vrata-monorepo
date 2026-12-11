# packages/server-kit — shared service runtime 🔴

The HTTP and lifecycle plumbing every NestJS service shares (`idp`, `admin-api`, `worker`),
so security-relevant server settings live in one place instead of three copies (B0.4b).
Red zone: it decides what every service sends to clients. Every change needs the lead maintainer's review.

## Public API (`src/index.ts`)

- `startService({ service, extensions, logger, otlpEndpoint, listeners, handleSignals })`:
  builds the extension registry (fails before any port opens), starts telemetry, creates every
  listener as its own Nest application, listens on `0.0.0.0`, logs `<service> listening` with
  `<name>_port` fields. `close()` drains (`/readyz` → 503), closes listeners in reverse start
  order, flushes telemetry, and is idempotent. A failed start logs `<service> failed to start`,
  closes what did start and rethrows.
- `createHttpApp(module, { logger, trustedProxyCidrs, nextRequestId })` and `fastifyOptions`:
  Fastify request log off, own request IDs, `trustProxy` only for the given CIDRs, proto
  poisoning errors, 128 KiB body limit, 30 s request timeout, 130 s keep-alive, helmet with the
  JSON CSP, `no-store`, `UniformErrorFilter`, router errors with the uniform body.
- `OpsModule.forRoot(core)`: `/healthz`, `/readyz`, `/metrics`. Import it only into the
  module of an internal listener (SEC-NET-02).
- `Lifecycle`, `ServiceCore`, `coreProviders`, tokens `LIFECYCLE`, `EXTENSION_REGISTRY`,
  `TELEMETRY`; `Public()` and `IS_PUBLIC` for guards; `createSignalHandler`;
  `createRequestIdGenerator`; `checkReadiness`, `createReadinessProbe`, `errorCodeFor`.

## Local rules

- No app imports: services depend on this package, never the reverse.
- No `node:crypto` (packages/crypto only) and no configuration loading: services pass their
  validated config values in.
- Behaviour shared by all services is tested here once; a service tests only what it adds
  (its listeners, prefixes, guards).
- Error responses are `{ "error": "<code>", "request_id": "<id>" }`; never put exception
  messages, stacks or parser details in a response, and never put secrets in exception
  messages (5xx are logged with their message).
- `fastify` is pinned to the exact version `@nestjs/platform-fastify` depends on; update both
  together, here and in every service.
- Request IDs are made by the process (boot time + one counter for all listeners) and never
  read from the request until Caddy sets them at the edge (B0.6).
- Create pooled clients (database, Valkey) at startup, never lazily inside a request: they
  would carry that request's log context into callbacks of later requests.

## Commands

```bash
pnpm --filter @vrata/server-kit test
pnpm --filter @vrata/server-kit exec vitest run -t SEC-
```
