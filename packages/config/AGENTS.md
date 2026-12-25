# packages/config 🟡

Typed, validated configuration for every service (task B0.2).

## Behaviour

- One Zod schema per service (`idpConfig`, `adminApiConfig`, …) built from shared pieces.
- Each secret variable `X` can be given as `X_FILE` (path to a file); in production
  (`VRATA_ENV=production`) the inline form is rejected for secrets.
- Values that appear in `.env.example` (placeholders such as `change-me`) are rejected when
  `VRATA_ENV=production`. (`NODE_ENV` is about the build mode and is `production` in every
  container image; `VRATA_ENV` is Vrata's own policy switch.)
- On invalid config the process exits with a list of problems that names variables but never
  prints their values.
- `VRATA_PUBLIC_AUTH_URL` must be an `https:` origin without path, query or trailing slash
  (except `http://localhost` forms in development).

- Secret values are `Secret` objects: they print as `[REDACTED]` in strings, JSON and
  `util.inspect`; code calls `.reveal()` only where the value is used (SEC-DATA-03).
- Key material is not read here: `VRATA_KEK_FILE` is passed on as a path and `@vrata/crypto`
  reads it (B1.1).
- Production also refuses reserved or local names (`example.*`, `*.test`, `*.localhost`,
  `127.x`) in public-facing values (public URLs, admin issuer, mail sender). Trusted-proxy
  ranges broader than `/8` are refused in every environment (`/0`, or `/1` halves that add up
  to trusting every client; IPv4-mapped IPv6 ranges count from the IPv4 part). Every problem is reported at once; a missing `VRATA_ENV` is a problem and the
  strictest rules apply.
- A test reads `.env.example` and fails if any example value of a secret or public setting
  would be accepted in production (it prints variable names only).

## Rules

- No other package reads `process.env` directly (lint rule `no-process-env` outside this
  package and tests).
- Frontend apps import only their own entry: `@vrata/config/login` (no secrets), `/console`,
  `/demo-rp`, or the public subset `/public`. The console entry holds secrets, so only modules
  marked `server-only` may import it.
