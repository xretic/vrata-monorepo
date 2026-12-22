# packages/logger 🟡

pino-based structured logging plus OpenTelemetry bootstrap (task B0.3).

## Behaviour

- JSON logs to stdout, always. For coloured output in development, pipe through `pino-pretty`
  on your own terminal; no pretty-printer ships in images (decision D6, B0.3).
- Every log line carries `service`, `request_id`, `trace_id`, and where known `realm` and
  `client_id`.
- Redaction (censor `[REDACTED]`) for keys matching, at any depth: `password`, `newPassword`,
  `secret`, `clientSecret`, `token`, `accessToken`, `refreshToken`, `idToken`, `code`,
  `codeVerifier`, `otp`, `authorization`, `cookie`, `set-cookie`, `x-api-key`, `kek`, `privateKey`,
  `secretKey`, `privateJwk`, `passwordHash`, `currentPassword`, `clientAssertion`,
  `idTokenHint`, `logoutToken`, `cookieKeys`.
  Keys match case-insensitively and ignoring `-`/`_` (`client_secret`, `Set-Cookie`). pino's
  built-in `redact` only supports fixed paths, so `redactDeep` runs in `formatters.log` and
  `formatters.bindings`. It also redacts bearer tokens and JWT-shaped strings under any key,
  as a whole value or inside longer text (error messages, stacks), never dumps byte buffers,
  and uses `toJSON` (config `Secret` prints `[REDACTED]`). The message and printf-style
  arguments (`logger.info('issued %s', token)`, `logger.error(err)`) never reach
  `formatters.log`, so a `hooks.logMethod` hook redacts them first.
  Database errors lose the values they quote: `params`, `detail`, `where` and the `params:` part
  of Drizzle's message and stack, and what SQLSTATE class 22 messages quote; the statement, table, constraint and `sqlstate` stay.
  Trade-off: `code` is redacted everywhere, including error codes; log them under `error_code`.
- Request logging records method, route template (not raw URL with query), status, duration.
- OpenTelemetry: traces and metrics via OTLP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; no-op
  otherwise. No personal data in span attributes. `startTelemetry({ service, otlpEndpoint })`
  is built from `sdk-trace`, `sdk-metrics`, `resources` and `context-async-hooks` plus the two
  OTLP/HTTP exporters, **not** `@opentelemetry/sdk-node`: that bundle pulls in gRPC (with
  `protobufjs`, which has an install script blocked by `strictDepBuilds`), Zipkin, Prometheus
  and log exporters. The resource carries only `service.name` (no host or process attributes).
  Instrumentations are added explicitly per service (B0.4). Log lines get `trace_id` from the
  active span when the request context has none.

## Rules

- The OTLP exporters are the only outbound HTTP that bypasses `@vrata/egress`
  (SEC-NET-01 exception): their endpoint comes solely from `OTEL_EXPORTER_OTLP_ENDPOINT`.
  Never let a tenant, a request or a job choose a telemetry target.
- A test proves each redacted key never appears in output (SEC-DATA-03). Adding a new secret
  field anywhere in the codebase means adding it here.
- Never log full request/response bodies.
