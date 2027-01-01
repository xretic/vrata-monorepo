---
"@vrata/idp": minor
"@vrata/worker": minor
"@vrata/admin-api": minor
"@vrata/login": minor
"@vrata/console": minor
---

People can have organizations of their own. In the console somebody creates an organization, becomes its owner and
invites others by e-mail as owner, administrator or viewer. Everybody sees their own organizations only; operators see
all, as before. By default only invited people can register for the console and only operators create organizations: set
`VRATA_CONSOLE_REGISTRATION=open` for the idp and admin-api to open both to everybody
(whoever creates an organization needs a confirmed address). The login app and the worker now
need `VRATA_PUBLIC_CONSOLE_URL`. Run the migrations first, then update all services.
