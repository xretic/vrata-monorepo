# ADR-0020: Send e-mails through the HTTP API of Resend

- **Status:** Proposed
- **Date:** 2026-12-23
- **Deciders:** Roma (asked for Resend on 2026-12-23; this record needs his review)
- **Changes:** the e-mail row of [stack.md](../stack.md) (Nodemailer over SMTP, React Email)

## Context

Registration, password reset and the security notices write domain events
([ADR-0017](0017-domain-events-outbox.md)), but nothing turned them into e-mails (B1.17). The plan
was Nodemailer with an SMTP server and templates in React Email. Neither package was added. Roma
chose [Resend](https://resend.com), a hosted service, to deliver the mails.

An e-mail with a verification or reset link carries a one-time token, so whoever delivers it can
use the link first. That holds for every mail provider, Resend included.

## Decision

1. The worker posts each mail to `https://api.resend.com/emails` with the egress client
   (SEC-NET-01). **No package is added**: Resend's own SDK is a thin wrapper around `fetch`, which
   would bypass the guard.
2. `MailTransport` (`apps/worker/src/email/transport.ts`) is the only place that knows Resend. A
   second provider is one more function there.
3. In development and tests mails go to Mailpit over its HTTP API and never leave the machine.
   Production refuses to start without a Resend key, or with Mailpit configured.
4. Templates are functions that return text in `en`, `cs`, `uk` and `ru`; one file turns text into
   HTML and escapes it. There are five short mails with one layout, so React is not worth a
   dependency in the worker.
5. The outbox relay gives retries, backoff and the dead state, so there is no second queue for
   e-mails. Resend's idempotency key (event ID and a hash of the content) keeps a retried notice
   from arriving twice.
6. At most five mails per user, kind and hour for what anybody can trigger without signing in.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| **Resend over HTTP (chosen)** | nothing to run, good delivery, no new dependency | a third party sees addresses and links; needs an account and internet access |
| `resend` npm package | typed calls | bypasses the egress guard; a dependency for one POST request |
| SMTP with Nodemailer | works with any provider and in closed networks | a dependency; SMTP is outside the egress guard; delivery is the operator's problem |
| React Email | previews while editing | React in the worker for five short texts |

## Consequences

- **Installations without internet access cannot send e-mail** until there is an SMTP transport.
  [enterprise-readiness.md](../architecture/enterprise-readiness.md) promises SMTP for air-gapped
  setups, so one is needed before that promise is sold.
- Operators need a Resend account with a verified sender domain, and a key with *sending access*
  only.
- **Click and open tracking must stay off** for the domain (Resend's default). Click tracking
  replaces the links in a mail with links to a tracking host, which would see the one-time tokens.
- Resend processes personal data (the address and the text of the mail): operators in the EU need
  a data processing agreement with it.
- A refused key or sender domain is logged as an error, and its events are dead after ten attempts
  in about four hours. Alerts on `vrata.email.messages{outcome="failed"}` come with B5.9.
- Revisit when somebody needs SMTP, or when mails should be editable per realm (B3.5).
