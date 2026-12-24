// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { sendTest, type SendTestDeps } from './send-test.js';
import { Secret } from '@vrata/config';
import { MailError, type OutgoingMail } from './transport.js';

const RESEND = { kind: 'resend', apiKey: new Secret('unused') } as const;
const MAILPIT = { kind: 'mailpit', url: 'http://127.0.0.1:8025' } as const;

function run(args: readonly string[], error?: Error, provider: SendTestDeps['provider'] = RESEND) {
  const mails: OutgoingMail[] = [];
  const lines: string[] = [];
  const code = sendTest(args, {
    transport: {
      send: (mail) => {
        mails.push(mail);
        return error === undefined ? Promise.resolve() : Promise.reject(error);
      },
    },
    provider,
    eventId: 'test-1',
    out: (line) => lines.push(`out ${line}`),
    err: (line) => lines.push(`err ${line}`),
  });
  return code.then((exit) => ({ exit, mails, lines }));
}

describe('sendTest', () => {
  it('sends one message and says who took it', async () => {
    const { exit, mails, lines } = await run(['ada@acme.com']);
    expect([exit, mails.length, mails[0]?.to]).toEqual([0, 1, 'ada@acme.com']);
    expect(lines[0]).toMatch(/^out accepted by Resend/);
    expect((await run(['ada@acme.com'], undefined, MAILPIT)).lines[0]).toMatch(
      /^out kept by Mailpit, see http:\/\/127\.0\.0\.1:8025/,
    );
  });

  it.each([[[]], [['nobody']], [['a@b.c', 'd@e.f']]])('refuses %j', async (args) => {
    const { exit, mails } = await run(args);
    expect([exit, mails.length]).toEqual([2, 0]);
  });

  it('explains a refused key or domain', async () => {
    const { exit, lines } = await run(['ada@acme.com'], new MailError('resend', 'bad_status', 403));
    expect(exit).toBe(1);
    expect(lines).toEqual([
      'err not sent: resend: bad_status 403',
      'err Check that the API key is valid, and that the domain of VRATA_MAIL_FROM is verified.',
    ]);
    expect((await run(['ada@acme.com'], new MailError('resend', 'timeout'))).lines).toHaveLength(1);
  });
});
