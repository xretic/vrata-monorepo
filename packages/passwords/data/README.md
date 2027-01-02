# Common and leaked passwords

`common-passwords.txt` is what the idp and admin-api refuse as a new password (SEC-AUTH-02), next to simple
patterns. 100 000 entries, one per line, NFKC and lower case, sorted by UTF-16 code units. The loader
(`src/common-passwords.ts`) refuses to start the services with a file that is not exactly so.

- **Source:** [SecLists](https://github.com/danielmiessler/SecLists),
  `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt`, downloaded on 2026-12-25 from
  the `master` branch. SHA-256 of the download:
  `424a3e03a17df0a2bc2b3ca749d81b04e79d59cb7aeec8876a5a3f308d0caf51`.
- **Licence:** MIT, see [`LICENSE-SecLists`](LICENSE-SecLists). Keep that file next to the list, in the
  images too.
- **Selection:** every entry of 15 characters or more, because that is the minimum without MFA, then the
  most common ones of 8 characters or more. Left out: e-mail addresses, links, numbers with the checksum
  of a payment card, and entries with control characters.

To update: download the list, note its checksum here, and run
`node scripts/build-common-passwords.mjs <downloaded list>`.
