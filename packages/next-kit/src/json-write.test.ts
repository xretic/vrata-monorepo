// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { readJsonWrite } from './json-write.js';

const ORIGIN = 'https://console.example.com';
const schema = z.strictObject({ name: z.string() });
const json = { 'Content-Type': 'application/json' };
const forbidden = { ok: false, error: 'forbidden' };
const invalid = { ok: false, error: 'invalid_request' };

function read(headers: Record<string, string>, body = '{"name":"a"}', origin?: string) {
  const request = new Request(`${ORIGIN}/api`, { method: 'POST', headers, body });
  return readJsonWrite(request, origin ?? ORIGIN, schema);
}

describe('readJsonWrite', () => {
  it.each(['application/json', 'Application/JSON; charset=utf-8'])(
    'SEC-SESS-03: accepts %s from our own origin',
    async (type) => {
      await expect(read({ 'Content-Type': type, Origin: ORIGIN })).resolves.toEqual({
        ok: true,
        value: { name: 'a' },
      });
    },
  );

  it.each([
    'https://evil.example',
    'https://auth.example.com',
    'https://console.example.com.evil.example',
    'http://console.example.com',
    'null',
  ])('SEC-SESS-03: refuses a write from %s', async (origin) => {
    await expect(read({ ...json, Origin: origin })).resolves.toEqual(forbidden);
  });

  it('SEC-SESS-03: refuses a write without Origin, and any write if ours is unknown', async () => {
    await expect(read(json)).resolves.toEqual(forbidden);
    const request = new Request(ORIGIN, { method: 'POST', headers: json, body: '{"name":"a"}' });
    await expect(readJsonWrite(request, undefined, schema)).resolves.toEqual(forbidden);
  });

  it.each(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data'])(
    'SEC-SESS-03: refuses %s, which a cross-site form can send',
    async (type) => {
      await expect(read({ 'Content-Type': type, Origin: ORIGIN })).resolves.toEqual(invalid);
    },
  );

  it.each(['', 'not json', '{"name":1}', '{"name":"a","extra":true}', `"${'a'.repeat(70_000)}"`])(
    'refuses a bad body',
    async (body) => {
      await expect(read({ ...json, Origin: ORIGIN }, body)).resolves.toEqual(invalid);
    },
  );
});
