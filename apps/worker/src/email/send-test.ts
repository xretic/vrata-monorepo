// SPDX-License-Identifier: Apache-2.0
import type { MailConfig } from '@vrata/config';
import { renderHtml, renderText } from './render.js';
import { MailError, type MailTransport } from './transport.js';

export interface SendTestDeps {
  readonly transport: Pick<MailTransport, 'send'>;
  readonly provider: MailConfig['provider']['kind'];
  readonly eventId: string;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const CONTENT = {
  language: 'en',
  subject: 'Vrata can send e-mail',
  paragraphs: ['This is the test message you asked for. The API key and the sender address work.'],
  closing: 'Nothing else happened, and there is nothing to do.',
};

/** Returns the exit code. */
export async function sendTest(args: readonly string[], deps: SendTestDeps): Promise<number> {
  const [to, ...rest] = args;
  if (to === undefined || rest.length > 0 || !/^[^\s@<>]+@[^\s@<>]+$/.test(to)) {
    deps.err('usage: send-test <e-mail address>');
    return 2;
  }
  try {
    await deps.transport.send({
      eventId: deps.eventId,
      to,
      subject: CONTENT.subject,
      html: renderHtml(CONTENT),
      text: renderText(CONTENT),
    });
  } catch (error) {
    if (!(error instanceof MailError)) throw error;
    deps.err(`not sent: ${error.message}`);
    if (error.misconfigured) {
      deps.err(
        'Check that the API key is valid, and that the domain of VRATA_MAIL_FROM is verified.',
      );
    }
    return 1;
  }
  deps.out(
    deps.provider === 'mailpit'
      ? 'sent to Mailpit, see https://mail.localhost (set VRATA_RESEND_API_KEY to deliver mail)'
      : 'accepted by Resend; if it does not arrive, see the log at https://resend.com/emails',
  );
  return 0;
}
