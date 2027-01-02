---
"@vrata/admin-api": minor
"@vrata/console": patch
"@vrata/idp": patch
"@vrata/login": patch
"@vrata/worker": minor
---

A `PUT` of an application, an organization or a role changes only what it contains, so a page that was open for a while no
longer undoes what somebody else has changed. A role takes `grant` and `revoke` instead of a whole list of permissions.
An e-mail address typed with a Turkish `İ` no longer gets limits of its own. `outbox --discard` drops events that can never be
delivered. The audit log and the search for users have indexes, and an organization is the same target in all its audit
events. The runbooks say which two variables `docker compose` needs.
