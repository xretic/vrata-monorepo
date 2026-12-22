# ADR-0017: Domain events through a transactional outbox

- **Status:** Proposed
- **Date:** 2026-12-07
- **Deciders:** Roma (red zone: `docs/adr/`)

## Context

Many features react to the same state changes: verification and security e-mails (Phase 1–2),
webhooks (B3.6), audit export (B3.7), back-channel logout (B3.8), SCIM and SIEM integrations
(Phase 4). The current design has `idp` and `admin-api` enqueue BullMQ jobs directly after
writing to PostgreSQL ([flows.md](../architecture/flows.md#2-registration-and-e-mail-verification)).
That has two problems:

1. **Lost or phantom work.** If the process crashes between the database commit and the
   enqueue, the e-mail or webhook is lost; if it enqueues before the commit and the
   transaction rolls back, a message describes something that never happened.
2. **The e-mail token gap.** `email_tokens` stores only `token_hash`, and job payloads may
   contain IDs only (SEC-DATA-03), so the worker that sends the verification link has no way
   to know the raw token it must put in the link.

Enterprise customers also expect a stable, documented catalog of events to integrate with.

## Decision

### 1. One write, three records

Every command that changes state runs one PostgreSQL transaction that writes:

1. the business rows;
2. the **audit event** (hash chain, SEC-DATA-05) — the tamper-evident record of who did what;
3. a **domain event** row in a new `domain_events` outbox table — the integration trigger.

A single helper in `packages/db` (`withEvents(tx, …)`) produces the audit event and the domain
event from the same command, so the two cannot drift apart.

`domain_events` columns: `id` (UUIDv7, also the idempotency key), `realm_id`, `type`,
`version`, `occurred_at`, `payload jsonb`, `trace_context`, `dispatched_at`, `attempts`.
Payloads contain **IDs and non-sensitive attributes only** — never secrets, tokens, password
material or full personal profiles.

### 2. Relay

A worker job polls undispatched rows with `SELECT … FOR UPDATE SKIP LOCKED`, one row per
transaction, so a crash repeats at most the event in hand. It hands each event to the subscribers registered on the `events.subscriber@1` extension point
([ADR-0014](0014-extension-points.md)) — in the core: e-mail, webhooks, audit export — and marks
it dispatched. Delivery is **at least once**; every subscriber is idempotent by event `id`.
Later, `LISTEN/NOTIFY` may wake the relay early; polling stays as the safety net. Dispatched
rows are purged after a configurable retention (default 7 days).

### 3. Event catalog

Event types are Zod schemas in `@vrata/contracts/events`, named `<entity>.<past-tense verb>`
(`user.created`, `user.password_changed`, `client.secret_rotated`, `session.revoked`) with an
integer `version` ([ADR-0016](0016-versioning-and-support.md)). The catalog is generated into
documentation; webhooks and future integrations expose the same names.

### 4. E-mails that carry one-time tokens

The command emits an intent event (`user.verification_requested`,
`user.password_reset_requested`). The **worker** consumes it in three steps: (1) in one
transaction, invalidate older tokens of the same purpose and store the hash of a new token;
(2) send the mail containing the raw token; (3) mark the event dispatched. If sending fails,
the retry mints a fresh token, which invalidates the unsent one, so at most the latest link
works. The raw token never appears in the outbox, a queue, or a log.
This requires `INSERT`/`UPDATE` on `email_tokens` for `vrata_worker` (grant change reviewed in
the migration of B1.25).

## Alternatives considered

| Option | Complexity | Pros | Cons |
|---|---|---|---|
| **Transactional outbox in PostgreSQL (chosen)** | medium | atomic with business data, no new infrastructure, replayable, ordered per realm | polling load and lag (seconds), a purge job |
| Enqueue to BullMQ after commit (current design) | low | simple | loses events on crash; does not solve the token gap |
| PostgreSQL `LISTEN/NOTIFY` only | low | instant | not durable: notifications are lost while no listener runs |
| Change data capture (Debezium, logical replication) | high | no application changes | heavy infrastructure for a team of two; leaks table shape as the event contract |
| Event bus (Kafka, NATS) | high | scale, fan-out | new stateful service to run; still needs an outbox for atomicity |

## Consequences

- New task **B1.25**: `domain_events` table, `withEvents` helper, relay job, first events
  (`user.created`, `user.registration_attempted`, `user.verification_requested`,
  `user.email_verified`, `user.password_reset_requested`,
  `user.password_changed`, `session.revoked`). B1.14, B1.15 and B1.17 build on it.
- [flows.md](../architecture/flows.md), [data-model.md](../architecture/data-model.md) and
  [services.md](../architecture/services.md) already describe this design (the worker, not
  the idp, mints e-mail tokens). If this ADR is rejected, revert those sections with it.
- Metrics: outbox lag (oldest undispatched event age), attempts, dead events. Alert when lag
  exceeds 1 minute.
- Webhooks (B3.6) and audit export (B3.7) become subscribers instead of separate pipelines.
- Revisit if event volume makes polling a measurable load on PostgreSQL (then add
  `LISTEN/NOTIFY` wake-ups or partition the table), or if customers require an external event
  bus (add a subscriber that publishes to it).
