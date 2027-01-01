# apps/demo-rp — demo relying party 🟢

A small Next.js site with its own sign-in, registration and password pages, whose server calls Vrata's API
(ADR-0023: `src/server/headless.ts`, `src/app/account/`; `openid-client` redeems the code and refreshes). It serves
two purposes: the target of Playwright end-to-end tests, and living documentation of how a real site integrates.

## Local rules

- Keep it small and idiomatic: it is copied by users as an integration example.
- It must behave like a well-written third-party app: PKCE for every sign-in, `iss` and `aud` checked, tokens on the
  server only, its forms protected against CSRF.
- The browser never calls Vrata's API and never sees the client secret, an `auth_session` or a token of
  Vrata; `src/account-answer.ts` is all it gets.
- Import no `@vrata/contracts`: an application of somebody else does not have them.
- Dev and CI only. It never appears in `compose.prod.yaml`.
- Its README is the "integrate your app" guide; update it when the integration changes.
