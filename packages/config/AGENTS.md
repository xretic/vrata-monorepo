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

## Rules

- No other package reads `process.env` directly (lint rule `no-process-env` outside this
  package and tests).
- Frontend apps import only the public subset (`@vrata/config/public`), which never contains
  secrets.
