# Local development setup

> Phase 0 builds the scripts referenced here (task B0.6). Commands that do not work yet are
> listed under [Status today](#status-today); keep this page in sync with reality.

## Status today

Updated 2026-12-19 (frontend code removed, to be rebuilt from F0.1). Tick items off here as their steps land
([execution plan](../plan/execution.md)).

| Works now | Command | Needs |
|---|---|---|
| Install | `pnpm install` | Node.js 26, pnpm 12 |
| All checks before a PR | `pnpm verify` | nothing else (no Docker) |
| Tests, security tests | `pnpm test`, `pnpm test -t SEC-` | Docker for the PostgreSQL and Valkey tests; without it they are skipped with a warning and only CI runs them |
| One package | `pnpm --filter @vrata/idp test` | — |
| New migration from a schema change (red zone) | `pnpm db:generate` | no database; read the SQL before you commit it |
| Local files | `pnpm dev:setup` | mkcert (without it the script writes everything except the certificates and exits 1) |
| Sign-in screens on sample data | `pnpm --filter @vrata/login dev`, then http://localhost:3100/dev/sign-in | no backend. Also `/dev/code`, `authenticator`, `consent`, `expired`, `reset-password`, `verify-email`, `dead-link`. The password `wrong` and the code `000000` are refused, `111111` locks |
| Everything on sample data, with real sign-in | `pnpm build`, then `pnpm demo`, then http://localhost:3424 | no Docker and no backend: stand-ins from `e2e/backend/`. The page lists the accounts, their current codes and the mail |
| Console on sample data | `pnpm --filter @vrata/console dev`, then http://localhost:3200 | no backend; the data resets when the server restarts |

| Not yet | Arrives with |
|---|---|
| `pnpm docker:up` / `docker:down` (the Next.js apps and the Dockerfiles do not exist yet) | B0.6 |
| `docker compose up -d` (infrastructure only): written, not yet verified on a clean machine | B0.6, B0.8 |
| `pnpm dev` for the NestJS apps (it starts the Next.js apps already) | B0.6 |
| `pnpm db:migrate` (runs after `pnpm build`, but nothing starts PostgreSQL and passes the settings of `vrata_owner` on the host yet; the `migrate` container does) | B0.6 |
| `pnpm db:seed` | B1.3 |
| `pnpm vrata admin bootstrap` | B1.21 |
| `pnpm dev:reset` | B0.6 |

Until Docker is needed (B0.5, B0.6), install, `pnpm verify` and the tests also run on native
Windows (Git Bash, or PowerShell with `pnpm.cmd`, see Troubleshooting); WSL2 (below) matters
once containers and file watching do.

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
pnpm install                 # respects minimumReleaseAge and allowBuilds; see supply-chain doc
pnpm dev:setup               # 1) .env from .env.example, .secrets/* with random values
                             #    and .secrets/valkey.acl from them
                             # 2) mkcert -install (asks for your password once)
                             # 3) certs for auth/console/demo/mail/grafana .localhost,
                             #    mkcert root CA copied to infra/certs/rootCA.pem
                             # 4) turbo telemetry off for this machine (root scripts
                             #    always run turbo with telemetry disabled, see scripts/turbo.mjs)
docker compose up -d         # postgres, valkey, mailpit, caddy
pnpm db:migrate && pnpm db:seed
pnpm dev                     # turbo runs all apps with hot reload on the host
```

Open https://auth.localhost to see the login app (real pages arrive in Phase 1), and
https://mail.localhost for e-mails.

Caddy (in Docker) reaches apps running on your host via `host.docker.internal`; this is
configured by the `*_UPSTREAM` variables in `.env`.

## Everything in containers

```bash
pnpm docker:up     # = docker compose -f compose.yaml -f compose.apps.yaml up --build
pnpm docker:down
```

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

## Observability (optional)

```bash
docker compose --profile observability up -d
```

Grafana at https://grafana.localhost with logs, traces and metrics from all services.

## Useful commands

| Command | What it does |
|---|---|
| `pnpm verify` | lint + typecheck + unit tests + dependency rules (run before every PR) |
| `pnpm test` | unit + integration tests (starts its own Postgres/Valkey in Docker) |
| `pnpm test -t SEC-` | only security-rule tests (coverage is not measured on filtered runs) |
| `pnpm e2e` | Playwright against the built apps and a stand-in backend; build first with `pnpm build` ([testing](testing.md#e2e-specifics)) |
| `pnpm db:generate` | generate a migration from schema changes (red zone) |
| `pnpm db:migrate` | apply migrations |
| `pnpm db:seed` | seed dev data (refuses to run in production) |
| `pnpm dev:reset` | stop stack, delete dev volumes, start fresh |

## Dev accounts (seeded, development only)

| Realm | E-mail | How to sign in |
|---|---|---|
| `default` | `alice@example.test` | password printed by `pnpm db:seed` |
| `system` | none seeded | run `pnpm vrata admin bootstrap --email you@example.test` and open the printed link |

## Troubleshooting

| Symptom | Fix |
|---|---|
| Browser says certificate is not trusted | Run `mkcert -install` again and restart the browser. |
| Windows PowerShell: `npm`/`pnpm` fails with "running scripts is disabled on this system" | The default execution policy blocks the `npm.ps1`/`pnpm.ps1` shims. Call `npm.cmd`/`pnpm.cmd` instead, or allow local scripts for your user once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. Git Bash and WSL2 are not affected. |
| `pnpm` not found right after `npm install -g pnpm@12` | Open a new terminal: terminals that were already open keep the old `PATH`. |
| `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` | A dependency version is younger than 3 days. Wait, or pick an older version. Never disable the setting. |
| `ERR_PNPM_... build scripts` blocked | A new dependency wants to run install scripts. Ask the lead maintainer before adding it to `allowBuilds`. |
| Caddy 502 for an app | The app is not running on the host, or the `*_UPSTREAM` variable is wrong. |
| Port 443 already in use | Stop other local web servers, or change `CADDY_HTTPS_PORT` in `.env`. |
| App on the host fails TLS when calling `https://auth.localhost` | Node does not read the OS trust store by default. The apps' `dev` scripts start Node with `--use-system-ca` (mkcert installed its CA there). |
| Network `10.213.0.0/24` overlaps with your LAN/VPN | Change the subnet and Caddy's `ipv4_address` in `compose.yaml` and `VRATA_TRUSTED_PROXY_CIDRS` in `.env`/`compose.apps.yaml`. |
