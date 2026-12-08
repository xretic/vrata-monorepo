---
name: new-endpoint
description: Add an HTTP endpoint to idp or admin-api with contract, guard, service, audit and tests. Use when the user asks to add or change an API route.
---

# New endpoint

1. Confirm: app (`idp` public, `idp` internal listener, or `admin-api`), method, path,
   who may call it, and the task ID. Paths on the idp public listener must fit
   `docs/architecture/routing-and-origins.md`; otherwise stop and ask.
2. Contract first, in `packages/contracts/src/<area>/`: request and response Zod schemas,
   error codes as a string-literal union. Export types.
3. Tests first:
   - success path;
   - validation failure → 400 with stable error code, no echo of input;
   - unauthenticated → 401, unauthorised → 403 (admin-api), wrong realm → 404/403;
   - rate limiting if the endpoint is reachable without authentication;
   - `SEC-` tests for every applicable rule (Origin + JSON for interaction endpoints,
     enumeration safety for auth endpoints).
4. Implement: controller (thin, guard applied), service (logic), repository calls through
   `@vrata/db`, audit event for state changes.
5. Update the OpenAPI output (admin-api) and docs if behaviour is user-visible.
6. Run `pnpm verify`.
