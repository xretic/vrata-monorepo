# apps/demo-rp — demo relying party 🟢

A minimal Next.js app that signs in through Vrata with authorization code + PKCE
(`openid-client`), and with forms of its own through the headless API (B1.32, ADR-0022:
`src/server/headless.ts`, `src/app/account/`). It serves two purposes: the target of Playwright end-to-end tests, and
living documentation of how a real application integrates with Vrata.

## Local rules

- Keep it small and idiomatic: it is copied by users as an integration example.
- It must behave like a well-written third-party app: validate `state`, `nonce` and `iss`,
  store tokens server-side, use exact redirect URIs.
- The browser never calls Vrata's API and never sees the client secret, an `auth_session` or a token of
  Vrata; `src/account-answer.ts` is all it gets.
- Import no `@vrata/contracts`: an application of somebody else does not have them.
- Dev and CI only. It never appears in `compose.prod.yaml`.
- Its README is the "integrate your app" guide; update it when the integration changes.
