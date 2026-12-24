// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { EgressClient, EgressRequest, EgressResult } from '@vrata/egress';
import { describe, expect, it } from 'vitest';
import { createMailTransport, MailError, mailpitTransport, resendTransport } from './transport.js';

const KEY = `fake-key-${String(Date.now())}`;
const mail = {
  eventId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  to: 'ada@example.test',
  subject: 'Hello',
  html: '<p>Hello</p>',
  text: 'Hello',
};
const ok: EgressResult = {
  ok: true,
  response: { status: 200, headers: {}, body: new Uint8Array(), url: '' },
};

/** Gives the answers one after the other, then repeats the last. */
function client(...answers: EgressResult[]) {
  const sent: { url: string; init: EgressRequest }[] = [];
  const egress: EgressClient = {
    request: (url, init = {}) => {
      sent.push({ url, init });
      return Promise.resolve(answers[Math.min(sent.length, answers.length) - 1] ?? ok);
    },
    close: () => Promise.resolve(),
  };
  return { sent, egress };
}
const resend = (egress: EgressClient) =>
  resendTransport(egress, { from: 'Acme <no-reply@acme.com>', apiKey: { reveal: () => KEY } });

async function failure(work: Promise<void>): Promise<MailError> {
  const error: unknown = await work.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof MailError)) throw new Error('expected a MailError');
  return error;
}

describe('Resend', () => {
  it('posts one mail to the API, with the key in the header only', async () => {
    const { sent, egress } = client();
    await resend(egress).send(mail);
    expect(sent).toHaveLength(1);
    const { url, init } = sent[0] ?? { url: '', init: {} };
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      authorization: `Bearer ${KEY}`,
      'content-type': 'application/json',
      'user-agent': 'vrata-worker',
    });
    expect(init.body).not.toContain(KEY);
    expect(JSON.parse(String(init.body))).toEqual({
      from: 'Acme <no-reply@acme.com>',
      to: ['ada@example.test'],
      subject: 'Hello',
      html: '<p>Hello</p>',
      text: 'Hello',
      headers: { 'Auto-Submitted': 'auto-generated' },
    });
  });

  const busy: EgressResult = { ok: false, error: 'bad_status', status: 429 };
  const patient = (egress: EgressClient, waits: number[]) =>
    resendTransport(egress, { from: 'no-reply@acme.com', apiKey: { reveal: () => KEY } }, (ms) => {
      waits.push(ms);
      return Promise.resolve();
    });

  it('waits when Resend has too many requests, and sends the same mail again', async () => {
    const { sent, egress } = client(busy, ok);
    const waits: number[] = [];
    await patient(egress, waits).send(mail);
    expect(waits).toEqual([1_000]);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it('gives up on a used up quota, and waits for nothing else', async () => {
    const waits: number[] = [];
    const quota = client(busy);
    expect((await failure(patient(quota.egress, waits).send(mail))).status).toBe(429);
    expect(waits).toEqual([1_000, 2_000]);
    expect(quota.sent).toHaveLength(3);
    const refused = client({ ok: false, error: 'bad_status', status: 422 });
    await failure(patient(refused.egress, waits).send(mail));
    expect(refused.sent).toHaveLength(1);
    expect(waits).toHaveLength(2);
  });

  it('repeats the idempotency key for the same mail only', async () => {
    const { sent, egress } = client();
    const transport = resend(egress);
    await transport.send(mail);
    await transport.send(mail);
    await transport.send({ ...mail, text: 'Hello with a new link' });
    const keys = sent.map(({ init }) => init.headers?.['idempotency-key'] ?? '');
    expect(keys[0]).toMatch(new RegExp(`^${mail.eventId}/[0-9a-f]{64}$`));
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    // Resend's limit.
    expect(keys[0]?.length).toBeLessThanOrEqual(256);
  });

  it('SEC-DATA-03: an error names the status, never the address or the key', async () => {
    const { egress } = client({ ok: false, error: 'bad_status', status: 422 });
    const error = await failure(resend(egress).send(mail));
    expect(error.message).toBe('resend: bad_status 422');
    expect(error.misconfigured).toBe(false);
  });

  it.each([401, 403])('knows that %i needs somebody to fix the settings', async (status) => {
    const { egress } = client({ ok: false, error: 'bad_status', status });
    expect((await failure(resend(egress).send(mail))).misconfigured).toBe(true);
  });

  it('reports a timeout without a status', async () => {
    const { egress } = client({ ok: false, error: 'timeout' });
    const error = await failure(resend(egress).send(mail));
    expect([error.message, error.status]).toEqual(['resend: timeout', undefined]);
  });
});

describe('Mailpit', () => {
  it.each([
    ['Vrata Dev <no-reply@example.test>', { Name: 'Vrata Dev', Email: 'no-reply@example.test' }],
    ['no-reply@example.test', { Email: 'no-reply@example.test' }],
  ])('splits the sender %s', async (from, expected) => {
    const { sent, egress } = client();
    await mailpitTransport(egress, { from, url: 'http://127.0.0.1:8025' }).send(mail);
    expect(sent[0]?.url).toBe('http://127.0.0.1:8025/api/v1/send');
    expect(JSON.parse(String(sent[0]?.init.body))).toMatchObject({
      From: expected,
      To: [{ Email: 'ada@example.test' }],
      Subject: 'Hello',
      HTML: '<p>Hello</p>',
      Text: 'Hello',
    });
  });

  it('SEC-NET-01: reaches exactly the configured address, and none in production', async () => {
    const paths: string[] = [];
    const server = createServer((request, response) => {
      paths.push(`${request.method ?? ''} ${request.url ?? ''}`);
      request.resume();
      response.setHeader('content-type', 'application/json');
      response.end('{"ID":"1"}');
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const config = {
      from: 'no-reply@example.test',
      provider: { kind: 'mailpit', url: `http://127.0.0.1:${String(port)}` },
    } as const;
    const transport = createMailTransport(config, 'test');
    await transport.send(mail);
    await transport.close();
    server.close();
    expect(paths).toEqual(['POST /api/v1/send']);
    expect(() => createMailTransport(config, 'production')).toThrow(/development and tests only/);
  });
});
