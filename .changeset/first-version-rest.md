---
"@vrata/idp": minor
"@vrata/worker": minor
"@vrata/admin-api": minor
"@vrata/login": minor
"@vrata/console": minor
---

The console can switch between organizations. After many failed sign-ins the browser has to do a proof of work. Error pages show a number that leads to
the cause in the log. A new organization can have its own session
limits (`session` in `POST /v1/realms`). Changes to a realm reach the idp within seconds. Run the migrations first, then
update the services. With an old worker changes to a realm take up to a minute, as before.
