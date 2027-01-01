---
"@vrata/idp": minor
"@vrata/worker": minor
"@vrata/admin-api": minor
"@vrata/login": minor
"@vrata/console": minor
---

Sites use Vrata only through the API of their own backend. The sign-in pages serve the console alone: every other
organization answers 404 at the authorization and end-session endpoints and has no consent screen, branding, public
clients or redirect URIs. An application is a name, a secret and the two pages that links in e-mails lead to; add those
pages to applications that have none. Every application with a secret can use the API now, also those for which it was off. `PUT …/clients/{clientId}/headless`, `…/email-links` and `…/branding` are gone.
Update all services together.
