---
"@vrata/idp": minor
"@vrata/worker": minor
"@vrata/admin-api": minor
---

A site keeps its own sign-in forms. Its backend signs users in, registers them and resets passwords through
`/realms/{realm}/api/v1/*` with its client secret, and links in e-mails lead to its own pages. Update the worker before the idp.
