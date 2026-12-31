# Local development setup

> The sign-in screens, the console and the demo application also run without a backend, on
> sample data: see [Frontend on sample data](#frontend-on-sample-data).

## Option A — Native (recommended for daily work: hot reload)

Requirements:

| Tool | Version | Check |
|---|---|---|
| Docker | 27+ with Compose v2 | `docker compose version` |
| Node.js | 26 LTS | `node -v` |
| pnpm | 12.x | `pnpm -v` (install: `npm install -g pnpm@12`, or the standalone installer from pnpm.io; Node 26 no longer ships Corepack) |
| mkcert | any recent | `mkcert -version` |

Windows: use WSL2 and keep the repository inside the Linux filesystem (`~/code/vrata`), not
under `/mnt/c`, or file watching and Docker volumes will be slow.

## First run

```bash
git clone https://github.com/xretic/vrata-monorepo.git vrata && cd vrata
pnpm install                 # respects minimumReleaseAge and allowBuilds; see supply-chain doc
pnpm dev:setup               # 1) mkcert -install (asks for your password once)
                             # 2) certs for auth/console/demo/mail/grafana .localhost
                             # 3) .env from .env.example, .secrets/* with random values
                             # 4) turbo telemetry off for this machine (root scripts
                             #    always run turbo with telemetry disabled, see scripts/turbo.mjs)
docker compose up -d         # postgres, valkey, mailpit, caddy
pnpm db:migrate && pnpm db:seed
pnpm dev                     # turbo runs all apps with hot reload on the host
```

https://auth.localhost is the login app and the OIDC endpoints; for example
https://auth.localhost/realms/default/.well-known/openid-configuration answers as soon as `pnpm dev`
runs. https://mail.localhost shows the e-mails.

Caddy (in Docker) reaches apps running on your host via `host.docker.internal`; this is
configured by the `*_UPSTREAM` variables in `.env`.

`pnpm dev` compiles a service again when its code changes and restarts it. Services take their
settings from `.env` and `.secrets/` (`scripts/dev-run.mjs`).

## Everything in containers

```bash
pnpm docker:up     # = docker compose -f compose.yaml -f compose.apps.yaml up --build
pnpm docker:down
```

The images of the frontend apps are not verified yet (B0.6). To start only the backend, name its services:
`docker compose -f compose.yaml -f compose.apps.yaml up --build caddy idp admin-api worker`.

Uses production-like images (distroless, read-only, non-root) with development configuration.
Slower to iterate, but needs no Node.js on the host. Run it before opening a PR that touches
Dockerfiles, Caddy or service configuration.

## Option B — Dev container (tools preinstalled)

Requirements: Docker Desktop (or Docker Engine on Linux), VS Code with the "Dev Containers"
extension.

1. Clone the repository and open it in VS Code → "Reopen in Container". Node.js 26, pnpm 12,
   mkcert and the GitHub CLI are installed inside; Docker commands talk to your host's Docker.
2. **Certificates:** browsers run on your host, so the local CA must be trusted there. Run
   `mkcert -install` once **on the host** (not in the container), then copy the host's
   `$(mkcert -CAROOT)/rootCA.pem` and `rootCA-key.pem` into the container's mkcert CA root
   before `pnpm dev:setup`, or simply run `pnpm dev:setup` on the host.
3. Use **full-container mode** (`pnpm docker:up`). Host-mode hot reload (`pnpm dev`) is not
   reachable from Caddy when the apps run inside the dev container.

## Frontend on sample data

| What | Command | Needs |
|---|---|---|
| Sign-in screens on sample data | `pnpm --filter @vrata/login dev`, then http://localhost:3100/dev/sign-in | no backend. Also `/dev/code`, `authenticator`, `expired`, `reset-password`, `verify-email`, `dead-link`. The password `wrong` and the code `000000` are refused, `111111` locks |
| Everything on sample data, with real sign-in | `pnpm build`, then `pnpm demo`, then http://localhost:3424 | no Docker and no backend: stand-ins from `e2e/backend/`. The page lists the accounts, their current codes and the mail |
| Console on sample data | `pnpm --filter @vrata/console dev`, then http://localhost:3200 | no backend; the data resets when the server restarts |

## E-mails

In development every mail lands in Mailpit, https://mail.localhost, and none leaves your machine.
To see a mail arrive in a real mailbox:

1. Create an API key with *sending access* at https://resend.com/api-keys and save it as
   `.secrets/resend_api_key`. Never paste it into a chat, an issue or a commit.
2. Set `VRATA_MAIL_FROM` in `.env`. Without a domain of your own use
   `Vrata Dev <onboarding@resend.dev>`; Resend then delivers only to the address of your account.
3. `pnpm mail:test you@example.com`

Remove the file to go back to Mailpit. The worker in Docker always uses Mailpit: its networks have
no way out.

## Observability (optional)

```bash
docker compose --profile observability up -d
```

Grafana at https://grafana.localhost with logs, traces and metrics from all services.

## Useful commands

| Command | What it does |
|---|---|
| `pnpm verify` | lint + typecheck + unit tests + dependency rules (run before every PR) |
| `pnpm test` | unit tests, and repository tests on an in-process PostgreSQL (PGlite); no Docker |
| `pnpm test:integration` | tests on real PostgreSQL 18 and Valkey, in containers of their own (stop the dev stack first) |
| `pnpm test:system` | builds the service images and signs the first administrator in through Caddy (stop the dev stack first) |
| `pnpm test -t SEC-` | only security-rule tests |
| `pnpm outbox` | events (e-mails) that wait or were given up; `--retry` starts those again |
| `pnpm mail:test <address>` | send one test e-mail (see [E-mails](#e-mails)) |
| `pnpm e2e` | Playwright against the built apps and a stand-in backend; build first with `pnpm build` ([testing](testing.md#e2e-specifics)) |
| `pnpm db:generate` | generate a migration from schema changes (red zone) |
| `pnpm db:migrate` | apply migrations |
| `pnpm db:seed` | dev data: realms, clients, users; safe to run again, refuses to run in production |
| `pnpm db:seed --new-passwords` | the same, and new passwords for the dev users |
| `pnpm db:rewrap` | show which KEK the stored secrets use; `--apply` moves them to the newest ([runbook](../security/kek-rotation.md)) |
| `pnpm dev:reset` | stop the stack and **delete its data** (database, Valkey, Caddy); then `docker compose up -d`, `pnpm db:migrate`, `pnpm db:seed` |

## Dev accounts (seeded, development only)

| Realm | E-mail | How to sign in |
|---|---|---|
| `default` | `alice@example.test`, `bob@example.test` | password printed by the first `pnpm db:seed`; only its hash is stored |
| `system` | none seeded | run `pnpm vrata admin bootstrap --email you@example.test` and open the printed link; or register on the sign-in page of the console, which development leaves open |

The seed also creates the clients of the apps, with the secrets from `.secrets/`: `console` in
`system` and `demo-rp` in `default`, a site with its own forms.
Registration is open in `default`. If the secrets, `VRATA_PUBLIC_CONSOLE_URL` or
`VRATA_PUBLIC_DEMO_URL` change, run it again.

`pnpm db:migrate`, `pnpm db:seed` and `pnpm vrata` build what they need and take their settings from
`.env` and `.secrets/` (`scripts/dev-run.mjs`). With everything in containers, seed with
`docker compose -f compose.yaml -f compose.apps.yaml run --rm seed`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `pnpm db:migrate` fails on a database from before 2026-12-23 | The first migration was replaced when the backend was merged. The development data has to go: `pnpm dev:reset`. |
| Browser says certificate is not trusted | Run `mkcert -install` again and restart the browser. |
| Windows PowerShell: `npm`/`pnpm` fails with "running scripts is disabled on this system" | The default execution policy blocks the `npm.ps1`/`pnpm.ps1` shims. Call `npm.cmd`/`pnpm.cmd` instead, or allow local scripts for your user once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. Git Bash and WSL2 are not affected. |
| `pnpm` not found right after `npm install -g pnpm@12` | Open a new terminal: terminals that were already open keep the old `PATH`. |
| `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` | A dependency version is younger than 3 days. Wait, or pick an older version. Never disable the setting. |
| `ERR_PNPM_... build scripts` blocked | A new dependency wants to run install scripts. Ask a maintainer before adding it to `allowBuilds`. |
| Caddy 502 for an app | The app is not running on the host, or the `*_UPSTREAM` variable is wrong. |
| Port 443 already in use | Stop other local web servers, or change `CADDY_HTTPS_PORT` in `.env`. |
| App on the host fails TLS when calling `https://auth.localhost` | Node does not read the OS trust store by default. The apps' `dev` scripts start Node with `--use-system-ca` (mkcert installed its CA there). |
| Network `10.213.0.0/24` overlaps with your LAN/VPN | Change the subnet and Caddy's `ipv4_address` in `compose.yaml` and `VRATA_TRUSTED_PROXY_CIDRS` in `.env`/`compose.apps.yaml`. |
