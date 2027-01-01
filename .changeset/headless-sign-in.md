---
"@vrata/idp": minor
"@vrata/worker": minor
"@vrata/admin-api": minor
---

A site can keep its own sign-in forms. Its backend signs users in, registers them and resets passwords through
`/realms/{realm}/api/v1/*` with its client secret, and links in e-mails can lead to its own pages. The API is off
until an administrator turns it on for the application. Update the worker before the idp.
