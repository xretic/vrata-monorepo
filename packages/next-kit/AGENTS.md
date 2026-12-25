# packages/next-kit 🔴

Security code shared by the three Next.js apps (`login`, `console`, `demo-rp`), so that each rule
has one implementation and one set of tests:

- `pageSecurity`: the CSP with a nonce per request and the security headers, for `proxy.ts`
  (SEC-WEB-01, SEC-WEB-02).
- `readJsonWrite`: a state-changing request must come from our own origin and be JSON
  (SEC-SESS-03).
- `safeReturnPath`: where a page may send the browser after sign-in (SEC-WEB-06).

## Rules

- No Next.js, no React, no environment access and no secrets: plain Web APIs in, plain values out.
  The apps read the configuration and pass it in.
- No authentication or authorization decisions (ADR-0013).
- A change to the CSP or the headers changes `docs/security/requirements.md` first.
