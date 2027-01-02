---
"@vrata/admin-api": minor
"@vrata/console": minor
"@vrata/idp": minor
---

Every organization has its own roles and groups of roles. Drag them into order: whoever stands higher manages those
below, and a role includes the roles inside it. Give roles to your team and to the users of your site, which reads
them from the claim `roles` (scope `roles`). People, organizations and applications have pictures, kept in a folder or in
S3 (`VRATA_STORAGE`), and a site gets them in the claim `picture`. Administrators change names, addresses, passwords and
second factors of users, and the name, language and registration of an organization. Stop admin-api, run the migrations, then start the new version. Administrators of existing organizations cannot set
passwords until an owner gives their role the permission. With
`compose.prod.yaml` pictures go to the new volume `media`; include it in your backup.
