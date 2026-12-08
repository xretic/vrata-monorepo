---
paths:
  - "apps/idp/**/*.ts"
  - "apps/admin-api/**/*.ts"
  - "apps/worker/**/*.ts"
---

# Backend rules (NestJS 12, Fastify)

- Controllers are thin: parse input (Zod schema from `@vrata/contracts`), call a service,
  map the result to a response DTO. Never return database rows directly.
- AuthN/AuthZ only through guards. A controller method without a guard must be explicitly
  marked public with a decorator and a comment explaining why.
- Expected failures return typed results; map them to stable error codes
  (`invalid_credentials`, `rate_limited`, …). The global exception filter hides internals.
- Database access only through repositories in `@vrata/db`. Transactions for multi-step
  writes. Use `realm_id` in every query on tenant-owned tables.
- Outbound HTTP only through the egress guard client. Never `fetch` an URL that came from a
  user, a client registration or a DB row without it.
- Logging: use the injected logger; log event names and IDs, never request bodies, headers,
  tokens, codes or passwords.
- Every state-changing operation that matters for security writes an audit event.
- Jobs (`worker`): payloads contain IDs only; handlers are idempotent; retries are bounded.
- Health/metrics endpoints only on the internal listener.
