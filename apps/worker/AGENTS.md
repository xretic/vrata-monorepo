# apps/worker — background jobs 🟡

BullMQ consumers on Valkey: `email`, `maintenance`, later `webhooks` and `audit-export`.
Internal only; listener :3002 serves health and metrics.

Read first: `docs/architecture/services.md#appsworker--background-jobs-internal`.

## Local rules

- Every BullMQ `Queue`/`Worker` uses `prefix: 'vrata:bull'`: the Valkey ACL allows only
  `vrata:*` keys (`docs/architecture/data-model.md#valkey-keys`).
- Work starts from the transactional outbox (`domain_events`, ADR-0017): the relay claims rows
  with `FOR UPDATE SKIP LOCKED`; every subscriber is idempotent by event ID.
- E-mails with one-time tokens: mint the token (store only its hash, invalidate older ones),
  send, then mark the event dispatched. The raw token exists only in memory and in the mail.
- Job and event payloads contain IDs and non-secret parameters only. Load data inside the handler.
- Handlers are idempotent (a job can run twice) and bounded (`attempts`, exponential backoff,
  dead-letter queue). Log job IDs, never payload contents that include personal data.
- Outbound HTTP (webhooks) only through the egress guard client from `@vrata/egress`;
  SMTP only to the configured host.
- E-mail templates live in `src/email/templates/` (React Email), translated in `en`, `cs`,
  `uk`, `ru`, with a plain-text alternative and no remote images or tracking pixels.
- Links in e-mails are built from `VRATA_PUBLIC_AUTH_URL` only, never from data in the job.
- Scheduled jobs (key rotation, purges) use BullMQ job schedulers with a stable id so they are
  not duplicated across replicas. Audit-chain verification is **not** a worker job: the worker
  role never reads audit events; operators schedule `vrata audit verify` (decision of 2026-12-17).

## Maintenance queue (B1.18)

- `src/maintenance/jobs.ts`: `outbox-relay` (every 5 s, up to 20 full batches and 60 s per run; an
  event that failed waits 30 s, then twice as long each time, dead after 10 attempts),
  `purge-expired` (every 15 min: expired `oidc_payloads` and `email_tokens`, dispatched
  `domain_events` older than 7 days, in bounded batches via `purgeExpired` in `@vrata/db`),
  `rotate-signing-keys` (hourly, `rotateAllSigningKeys`; the domain policy decides whether a
  rotation is due). Job data is empty; logs and metrics carry counts only.
- The relay is scheduled only when at least one `events.subscriber` is registered: with none,
  every event would be marked dispatched without anyone handling it. The e-mail subscribers of
  B1.17 will be core defaults, so the relay then always runs.
- `src/maintenance/queue.ts`: queue `maintenance`, prefix `vrata:bull`, one scheduler per job
  (`upsertJobScheduler`), concurrency 1 per replica, `attempts: 1` (the next tick retries),
  `removeOnComplete`, last 100 failures kept. A run whose relay left events undelivered logs a
  warning, one that gave an event up for good (`dead`) an error: somebody has to look at it. On start it removes the schedulers of jobs this
  version does not have (during a rolling update the older replica must not start last).
  BullMQ and ioredis errors go to the logger, never to stderr.
- Metrics (OpenTelemetry, exported over OTLP when configured): `vrata.maintenance.runs`
  (job, outcome), `vrata.maintenance.duration` (ms), `vrata.maintenance.items` (job, kind).
- `src/runtime.ts`: the `vrata_worker` pool and one `ioredis` connection
  (`maxRetriesPerRequest: null`, as BullMQ workers require). HTTP listens before the queue is
  scheduled, so `/readyz` can say that Valkey is down. Stop order: worker (finishes the
  running job; the relay stops after the current event and keeps what it delivered), queue, HTTP, connections.
- `/readyz` is down without the database or Valkey (`dependencyCheck` in `@vrata/server`).
- Unit tests fake the BullMQ ports; `integration/worker.test.ts` runs two replicas on a real
  Valkey and PostgreSQL (`pnpm test:integration`).
