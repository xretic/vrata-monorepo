# apps/worker — background jobs 🟡

BullMQ consumers on Valkey: `email`, `maintenance`, later `webhooks` and `audit-export`.
Internal only; listener :3002 serves health and metrics.

Read first: `docs/architecture/services.md#appsworker--background-jobs-internal`.

## Layout

```
src/main.ts           open-source entry: bootstrapWorker({ extensions: [] })
src/bootstrap.ts      composition root (ADR-0014), exported as @vrata/worker/bootstrap; one
                      listener :3002 (health, readiness, metrics) started by @vrata/server-kit
src/worker.module.ts  OpsModule only: the worker serves no other HTTP route
```

Queues arrive with B1.17 (e-mail) and B1.18 (maintenance). Their shutdown step (stop taking
jobs, wait for running ones) goes before the listener closes.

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
- Scheduled jobs (key rotation, purges, audit-chain verification) use BullMQ repeatable jobs
  with a stable job ID so they are not duplicated across replicas.
