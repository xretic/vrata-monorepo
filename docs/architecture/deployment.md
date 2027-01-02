# Deployment, operations and observability

## Environments

| Environment | How | Data |
|---|---|---|
| Local dev | `compose.yaml` (infra) + `pnpm dev` on the host, or `pnpm docker:up` (adds `compose.apps.yaml`) for everything in containers | throwaway volumes |
| CI | `compose.yaml` for integration tests (`pnpm test:integration`); `compose.yaml` + `compose.apps.yaml` for end-to-end tests | ephemeral |
| Self-hosted production (single host) | `compose.prod.yaml` + Docker secrets ([reference file](../../compose.prod.yaml)) | persistent volumes, backups |
| Production (cluster) | Helm chart (Phase 5) | managed PostgreSQL recommended |

## Container images

Built from `infra/docker/*.Dockerfile`:

- Multi-stage: `turbo prune` → install with frozen lockfile → build → copy only runtime files.
- Builder: `node:26-trixie-slim`. Runtime: `gcr.io/distroless/nodejs26-debian13:nonroot`
  (no shell, no package manager, runs as UID 65532). Builder and runtime are both Debian 13 /
  glibc, so native modules (`argon2`) built in one load in the other.
- Next.js apps use `output: 'standalone'`.
- Images are multi-arch (amd64, arm64), carry an SBOM, are signed with cosign (keyless,
  GitHub OIDC), and get SLSA build provenance (see [supply-chain](../security/supply-chain.md)).
- Base images are pinned by digest; Renovate updates the digests.

## Runtime hardening (compose and Kubernetes alike)

```yaml
read_only: true
tmpfs: [/tmp]
user: "65532:65532"
cap_drop: [ALL]
security_opt: [no-new-privileges:true]
pids_limit: 256
mem_limit: 512m       # tune per service; idp needs headroom for argon2 (64 MiB per hash)
restart: unless-stopped
```

Networks: `edge` (Caddy only), `app` (Caddy + apps), `data` (apps + Postgres + Valkey,
`internal: true` so it has no route out). Only Caddy publishes ports.

## Configuration and secrets

- Configuration via environment variables, validated at start-up by `packages/config` (Zod).
  The process exits with a clear error if anything is missing or malformed.
- Secrets are read from files (`*_FILE` variables pointing to `/run/secrets/...`), never
  from plain environment variables in production. See [secrets.md](../security/secrets.md).

## Commands

Every command in the runbooks is for the folder with `compose.prod.yaml` and for a shell that knows these two. Without the
second, Compose stops at the first variable that is not set:

```bash
export COMPOSE_FILE=compose.prod.yaml            # with S3: compose.prod.yaml:compose.s3.yaml
export COMPOSE_ENV_FILES=/etc/vrata/vrata.env
```

## Pictures

idp and admin-api share the volume `media` (`VRATA_STORAGE_DIR`, `/data/media` in the images); the idp mounts it read-only.
Include it in the backup together with the database ([ADR-0025](../adr/0025-object-storage-for-pictures.md)).

For several servers, keep them in a private S3 bucket: add `compose.s3.yaml` to `COMPOSE_FILE` and set `VRATA_S3_BUCKET`, `VRATA_S3_REGION`
and `VRATA_S3_ACCESS_KEY_ID`, with the secret key in `/etc/vrata/secrets/s3_secret_access_key`. `VRATA_S3_ENDPOINT` names another
server with the same protocol; it needs a public address and `https`. Without it, the name of the bucket must have no dots:
it becomes part of the host name, and Amazon's certificate does not cover that. To move, copy the folder `avatars` into the bucket
with the same paths.

## The console client

The console signs its users in like any other application, as the OIDC client `console` of the `system`
realm. The job `console-client` of `compose.prod.yaml` creates it at the first start, after the
migrations, from `VRATA_CONSOLE_HOST` and `/etc/vrata/secrets/console_client_secret`. At every later start
it compares, and writes only a difference, with an audit event (`client.created`, `client.updated`). So
these two are the source of truth: a change made to this client in the console lasts until the next start.

The job creates no user. The first administrator still comes from
`vrata admin bootstrap --email you@acme.com`, run in the admin-api image:

```bash
docker compose run --rm --no-deps admin-api \
  dist/cli/main.js admin bootstrap --email you@acme.com
```

To change the secret, replace the file and run the following; until the second command is done nobody can
sign in to the console:

```bash
docker compose run --rm console-client
docker compose up -d --force-recreate --no-deps console
```

## Who can use the console

By default only people whom an organization invited can open an account there, and only operators create
organizations: the right choice when a company runs Vrata for itself. With `VRATA_CONSOLE_REGISTRATION=open`
in `/etc/vrata/vrata.env` anybody registers and, once the address is confirmed, creates up to three organizations of their own
([ADR-0024](../adr/0024-self-service-organizations.md)). Either way everybody sees only their own ones.

## Legal pages

The sign-in app has three pages in all 20 languages: `/legal/cookies`, which lists every cookie, `/legal/privacy` and
`/legal/terms`. Vrata sets only cookies that are needed or that keep a choice of the visitor, so the short notice about
them asks for nothing. **If you add anything that tracks people, this is no longer true and you need their consent first.**

The texts say what the software does with the accounts of the console. They name nobody: not who runs the installation,
nor how to reach them, nor the hosting company, nor Resend, which sends the e-mails. **Once people outside your own team
can open an account, the law usually wants them to know all that** (in the EU, Art. 13 GDPR). Then write pages of your
own, have a lawyer read them, and set `VRATA_PRIVACY_URL` and `VRATA_TERMS_URL` in `/etc/vrata/vrata.env`: the links
lead there, and the built-in pages are gone.

The users of your sites never see these pages. Each site needs its own.

## E-mail

The worker sends through [Resend](https://resend.com) ([ADR-0020](../adr/0020-email-through-resend.md)).

1. Add and verify the sender domain at Resend. Leave click and open tracking **off**: click tracking
   would send the one-time links through another host.
2. Create an API key with *sending access* and store it as `/etc/vrata/secrets/resend_api_key` with
   the owner and mode of the other secrets.
3. Set `VRATA_MAIL_FROM`, for example `Acme <no-reply@mail.acme.com>`, on that domain.
4. Check: `docker compose run --rm worker dist/send-test.js you@acme.com`.

A mail that fails is tried ten times within about four hours. After that its event is **dead**: the
worker logs an error ("gave up on items") and leaves it alone. When Resend was down for longer, or the
key was wrong, fix the cause and start them again:

```bash
docker compose run --rm worker dist/outbox.js            # what waits, what is dead
docker compose run --rm worker dist/outbox.js --retry
docker compose run --rm worker dist/outbox.js --discard  # those that can never work, such as a wrong address
```

Links that people asked for more than 24 hours ago are not sent any more; notices such as "your password
was changed" are. Metrics to alert on: `vrata_outbox_events{state="dead"}` above 0, and
`vrata_outbox_oldest_waiting` above a minute.

The language of the mails is the realm setting `locale`: one of the 20 in `packages/contracts/src/realm-settings.ts`, `en` by default.

## Audit log

Run the check regularly, for example every night, and alert on an exit code other than 0:

```bash
docker compose run --rm --no-deps -T admin-api \
  dist/cli/main.js audit verify --anchors < admin-api.log
```

`admin-api.log` is the log of admin-api, as old as you want to look back; lines that are not anchors are
skipped. Take it from the system you ship your logs to, not from the same host: whoever can rewrite the
database there can usually edit local log files as well. Without `--anchors` the command finds edited and
missing events, but not that the newest ones were cut off.

## Locked-out administrator

Somebody lost the phone with the authenticator app, or forgot the password and gets no e-mail:

```bash
docker compose run --rm --no-deps migrate \
  dist/recover-admin.js --email root@acme.com
```

It removes the password, the authenticator app and all sessions of this administrator and prints a
link that works once within 24 hours. The link sets a new password, and the next sign-in asks to set up
an authenticator app again. Give the link only to that person, over a channel you trust: until it is
used, whoever has it becomes this administrator. Before you run it, make sure who is asking; "I lost my
phone" is what a thief says too.

- Works for active users of the `system` realm who are operators or work in an organization, and is written to
  the audit log (`admin.recovered`). Open invitations that they sent are withdrawn.
- It runs as `vrata_owner` in a one-off container on the server. No service can do this, and there is no
  API for it.
- If no active owner is left: `vrata admin bootstrap --email …` creates a new one.
- In development: `pnpm admin:recover --email …`.

## Database operations

- Migrations run in a one-off `migrate` container before the new app version starts.
- Backups: nightly `pg_dump` (encrypted with `age`) plus WAL archiving for point-in-time
  recovery in larger deployments. **A backup that has never been restored is not a backup**:
  CI runs a monthly restore test (Phase 5).
- The KEK is **not** in the database backup. Losing the KEK means losing every `_enc` column;
  store it separately (see [secrets.md](../security/secrets.md)). Changing it:
  [runbook](../security/kek-rotation.md).

## Scaling

- `idp`, `admin-api`, `login`, `console` are stateless; scale horizontally.
- `oidc-provider` instances are per process; all state is in Postgres/Valkey, so any replica
  can serve any request.
- argon2 hashing is CPU and memory bound: the idp limits concurrent hashes per process (a
  semaphore) and returns `503` with `Retry-After` when saturated, instead of falling over.
- Valkey: single instance is fine at first; losing it loses rate-limit counters and pending
  jobs, not identities. While it is away, sign-in goes on and each idp instance counts in memory. Use Valkey with persistence (AOF) so queued e-mails survive restarts.

## Observability

| Signal | Tool | Notes |
|---|---|---|
| Logs | pino (JSON) → stdout → collector | One line per request with `request_id`, `realm`, `client_id`, outcome. Redaction list in `packages/logger` covers `password`, `token`, `code`, `secret`, `authorization`, `cookie`, `set-cookie`. |
| Traces | OpenTelemetry SDK → OTel Collector | W3C trace context propagated Caddy → apps. No PII in span attributes. |
| Metrics | OpenTelemetry metrics (Prometheus scrape on internal listener) | login success/failure by reason, MFA challenges, token issuance by grant, argon2 queue depth, rate-limit rejections, queue lag. |
| Audit | `audit_events` table (+ export in Phase 3) | Separate from logs; retention configurable per realm. |
| Dev stack | `grafana/otel-lgtm` (Grafana, Loki, Tempo, Prometheus in one container) | `docker compose --profile observability up`. |

Alerts worth having from day one in production: spike in failed logins per realm,
refresh-token reuse detected, signing key older than rotation period, queue dead letters,
5xx rate, certificate expiry.

## Release process

1. Changesets describe user-facing changes in each PR.
2. Merging the "Version packages" PR creates a tag; the release workflow builds, signs and
   publishes images to GHCR, attaches SBOMs, and drafts release notes.
3. Security fixes follow [SECURITY.md](../../SECURITY.md): private advisory, fix, release,
   then disclosure.
