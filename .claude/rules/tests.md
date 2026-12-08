---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/test/**"
  - "e2e/**"
---

# Test rules

- Never delete, skip or weaken an existing test to make a change pass. If a test is wrong,
  explain why and ask.
- Security tests carry the rule ID in the name: `it('SEC-PROT-05: reused refresh token revokes grant', …)`.
- Integration tests use Testcontainers helpers from `@vrata/testing`; no shared global
  database between test files.
- No network access to the internet in tests. Upstream IdPs are mocked by a second Vrata realm
  or recorded fixtures.
- Inject clocks and random sources; no `sleep` for timing, no flaky retries.
- Test data uses `example.test` / `example.com` addresses and obviously fake secrets
  generated at runtime. Never paste real tokens, keys or passwords into fixtures.
- e2e: read mail through the Mailpit API; WebAuthn through the virtual authenticator; run axe
  on every new page.
