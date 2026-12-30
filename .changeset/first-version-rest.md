---
"@vrata/idp": minor
"@vrata/worker": minor
"@vrata/admin-api": minor
"@vrata/login": minor
"@vrata/console": minor
---

An organization can give its sign-in pages a logo and a colour, in the console or with
`PUT /v1/realms/{realm}/branding`. The console can switch between organizations and turn on a site's own sign-in
form. After many failed sign-ins the browser has to do a proof of work. Error pages show a number that leads to
the cause in the log. A new organization can have its own session
limits (`session` in `POST /v1/realms`). Changes to a realm reach the idp within seconds. Run the migrations first, then
update the services. With an old worker changes to a realm take up to a minute, as before.
