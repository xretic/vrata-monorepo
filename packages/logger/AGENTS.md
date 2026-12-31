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
  `idTokenHint`, `logoutToken`, `cookieKeys`, `authorizationCode`, `authSession`.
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
- OpenTelemetry: metrics are always collected; `telemetry.scrapeMetrics()` returns them in the
  Prometheus text format (`PROMETHEUS_CONTENT_TYPE`) for each service's internal `/metrics`
  route. Traces, and pushed metrics, go over OTLP only when `OTEL_EXPORTER_OTLP_ENDPOINT` is
  set. `startTelemetry` is built from `sdk-trace`, `sdk-metrics`, `resources` and
  `context-async-hooks` plus the two OTLP/HTTP exporters and `exporter-prometheus`, **not** `@opentelemetry/sdk-node`: that bundle pulls in gRPC (with
  `protobufjs`, which has an install script blocked by `strictDepBuilds`), Zipkin and log
  exporters. The resource carries only `service.name` (no host or process attributes).
  Instrumentations are added explicitly per service. Log lines get `trace_id` from the active
  span when the request context has none.
- The Prometheus exporter is a pull reader only: `preventServerStart: true`, so it never opens
  its own HTTP server (default :9464, a listener outside the service's control; SEC-NET-02),
  and its request handler is not used (it writes collection errors into the response body).
  `scrapeMetrics()` rejects instead, and the service's error filter answers with its uniform
  500 body. Partial collection errors (a throwing observable callback) are logged at `warn`
  with their count and names, never their messages. Concurrent scrapes share one collection;
  keep observable callbacks in memory (no database or network calls).
- `startTelemetry({ service, otlpEndpoint, logger })` throws if OpenTelemetry globals are
  already registered in the process (the API would only report it to its silent `diag`), and
  `shutdown()` unregisters only what that instance registered.

## Rules

- The OTLP exporters are the only outbound HTTP that bypasses `@vrata/egress`
  (SEC-NET-01 exception): their endpoint comes solely from `OTEL_EXPORTER_OTLP_ENDPOINT`.
  Never let a tenant, a request or a job choose a telemetry target.
- A test proves each redacted key never appears in output (SEC-DATA-03). Adding a new secret
  field anywhere in the codebase means adding it here.
- Never log full request/response bodies.
- Span and metric attributes never carry personal data or unbounded values (user IDs,
  e-mails, IPs, raw URLs): metric labels end up on the scrape page and every label value is a
  new time series. Use route templates, realm IDs and fixed outcome codes.

## Rules

- The OTLP exporters are the only outbound HTTP that bypasses `@vrata/egress`
  (SEC-NET-01 exception): their endpoint comes solely from `OTEL_EXPORTER_OTLP_ENDPOINT`.
  Never let a tenant, a request or a job choose a telemetry target.
- A test proves each redacted key never appears in output (SEC-DATA-03). Adding a new secret
  field anywhere in the codebase means adding it here.
- Never log full request/response bodies.
