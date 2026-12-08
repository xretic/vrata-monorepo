# packages/logger 🟡

pino-based structured logging plus OpenTelemetry bootstrap (task B0.3).

## Behaviour

- JSON logs to stdout; pretty output only when `VRATA_ENV=development` and stdout is a TTY.
- Every log line carries `service`, `request_id`, `trace_id`, and where known `realm` and
  `client_id`.
- Redaction (censor `[REDACTED]`) for keys matching, at any depth: `password`, `newPassword`,
  `secret`, `clientSecret`, `token`, `accessToken`, `refreshToken`, `idToken`, `code`,
  `codeVerifier`, `otp`, `authorization`, `cookie`, `set-cookie`, `x-api-key`, `kek`, `privateKey`.
- Request logging records method, route template (not raw URL with query), status, duration.
- OpenTelemetry: traces and metrics via OTLP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; no-op
  otherwise. No personal data in span attributes.

## Rules

- A test proves each redacted key never appears in output (SEC-DATA-03). Adding a new secret
  field anywhere in the codebase means adding it here.
- Never log full request/response bodies.
