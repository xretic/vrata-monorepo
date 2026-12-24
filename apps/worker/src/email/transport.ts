// SPDX-License-Identifier: Apache-2.0
// Hands a finished e-mail to whoever delivers it (B1.17, ADR-0020): Resend, or Mailpit on the
// developer's machine, both over HTTP through the egress guard (SEC-NET-01). Errors say what went
// wrong and never contain the address, the text or the API key (SEC-DATA-03).

import { setTimeout as sleep } from 'node:timers/promises';
import type { MailConfig } from '@vrata/config';
import { sha256 } from '@vrata/crypto';
import { createEgressClient, type EgressClient, type EgressResult } from '@vrata/egress';

export interface OutgoingMail {
  /** The domain event it answers. */
  readonly eventId: string;
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export interface MailTransport {
  /** Resolves once the provider has taken the mail over; rejects with a `MailError`. */
  send(mail: OutgoingMail): Promise<void>;
  close(): Promise<void>;
}

export class MailError extends Error {
  constructor(
    readonly provider: MailConfig['provider']['kind'],
    readonly reason: string,
    readonly status?: number,
  ) {
    super(`${provider}: ${reason}${status === undefined ? '' : ` ${String(status)}`}`);
    this.name = 'MailError';
  }

  /** The key or the sender domain is refused: every mail will fail until somebody fixes it. */
  get misconfigured(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

const RESEND_URL = 'https://api.resend.com/emails';
/** Tells other mail systems not to answer with an out-of-office note (RFC 3834). */
const HEADERS = { 'Auto-Submitted': 'auto-generated' };

/**
 * Resend takes 10 requests a second from a team and answers 429 to the rest. A full second later
 * there is room again; without the wait a burst of mails would use up its attempts on 429s. A used
 * up daily or monthly quota is a 429 too: then this gives up and the relay tries again later.
 */
const BUSY = 429;
const BUSY_WAITS_MS: readonly number[] = [1_000, 2_000];

function taken(provider: MailConfig['provider']['kind'], result: EgressResult): void {
  if (!result.ok) throw new MailError(provider, result.error, result.status);
}

export function resendTransport(
  client: EgressClient,
  settings: { readonly from: string; readonly apiKey: { reveal(): string } },
  /** Replaced in tests. */
  pause: (ms: number) => Promise<unknown> = sleep,
): MailTransport {
  return {
    async send(mail) {
      const body = JSON.stringify({
        from: settings.from,
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        headers: HEADERS,
      });
      // Resend drops a repeated request with the same key for 24 hours, and refuses the key with
      // another content. A retry of a notice has the same content, so it arrives once; a retry
      // with a new one-time link is another mail, because only the new link works.
      const digest = Buffer.from(sha256(body)).toString('hex');
      const post = () =>
        client.request(RESEND_URL, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${settings.apiKey.reveal()}`,
            'content-type': 'application/json',
            'idempotency-key': `${mail.eventId}/${digest}`,
            // Without it Resend answers 403.
            'user-agent': 'vrata-worker',
          },
          body,
        });
      let result = await post();
      for (const wait of BUSY_WAITS_MS) {
        if (result.ok || result.status !== BUSY) break;
        await pause(wait);
        result = await post();
      }
      taken('resend', result);
    },
    close: () => client.close(),
  };
}

function mailbox(from: string): { readonly Name?: string; readonly Email: string } {
  const named = /^([^<>"\r\n]+)<([^<>\s]+)>$/.exec(from);
  return named?.[1] === undefined || named[2] === undefined
    ? { Email: from }
    : { Name: named[1].trim(), Email: named[2] };
}

/** Mailpit keeps every mail for its web page (https://mail.localhost); nothing leaves the host. */
export function mailpitTransport(
  client: EgressClient,
  settings: { readonly from: string; readonly url: string },
): MailTransport {
  const url = new URL('/api/v1/send', settings.url).href;
  return {
    async send(mail) {
      taken(
        'mailpit',
        await client.request(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            From: mailbox(settings.from),
            To: [{ Email: mail.to }],
            Subject: mail.subject,
            HTML: mail.html,
            Text: mail.text,
            Headers: HEADERS,
          }),
        }),
      );
    },
    close: () => client.close(),
  };
}

export function createMailTransport(
  config: MailConfig,
  environment: 'development' | 'test' | 'production',
): MailTransport {
  const { from, provider } = config;
  if (provider.kind === 'resend') {
    return resendTransport(createEgressClient({ environment }), { from, apiKey: provider.apiKey });
  }
  // The configuration allows an IP address only, and none in production; the guard checks again.
  const { hostname } = new URL(provider.url);
  const client = createEgressClient({
    environment,
    allowHttpHosts: [hostname],
    allowedPrivateAddresses: [hostname],
  });
  return mailpitTransport(client, { from, url: provider.url });
}
