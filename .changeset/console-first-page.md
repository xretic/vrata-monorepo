---
"@vrata/console": patch
"@vrata/idp": patch
---

The console opens a realm that exists instead of a "not found" page on a new installation, does not offer a 21st
redirect URI that cannot be saved, and names sign-outs, second factors and key revocations in the audit log. Limits
per address treat `::ffff:cb00:7107` as the IPv4 address it is.
