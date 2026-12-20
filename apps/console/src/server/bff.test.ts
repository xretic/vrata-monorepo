// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AdminApiError } from './admin-api/admin-api';
import { readWrite, respond } from './bff';

const ORIGIN = 'https://console.example.com';
const schema = z.strictObject({ name: z.string() });

function write(headers: Record<string, string>, body = '{"name":"a"}'): Request {
  return new Request(`${ORIGIN}/api/realms/default/clients`, { method: 'POST', headers, body });
}
const json = { 'Content-Type': 'application/json' };

const config = vi.hoisted(() => ({ consoleOrigin: vi.fn<() => string>() }));
vi.mock('./config', () => config);

beforeEach(() => {
  config.consoleOrigin.mockReturnValue(ORIGIN);
});
describe('readWrite', () => {
  it('SEC-SESS-03: accepts JSON from our own origin', async () => {
    const request = write({ ...json, Origin: ORIGIN });
    await expect(readWrite(schema, request)).resolves.toEqual({ name: 'a' });
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['a sibling host', 'https://auth.example.com'],
    ['a look-alike host', 'https://console.example.com.evil.example'],
    ['plain http', 'http://console.example.com'],
    ['an opaque origin', 'null'],
  ])('SEC-SESS-03: refuses a write from %s', async (_name, origin) => {
    await expect(readWrite(schema, write({ ...json, Origin: origin }))).rejects.toThrow(
      'forbidden',
    );
  });

  it('SEC-SESS-03: refuses a write without Origin', async () => {
    await expect(readWrite(schema, write(json))).rejects.toThrow('forbidden');
  });

  it('SEC-SESS-03: refuses every write when our origin is not configured', async () => {
    config.consoleOrigin.mockImplementation(() => {
      throw new Error('not configured');
    });
    const request = write({ ...json, Origin: 'http://localhost:3200' });
    await expect(readWrite(schema, request)).rejects.toThrow('not configured');
  });

  it.each(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data'])(
    'SEC-SESS-03: refuses %s, which a cross-site form can send',
    async (type) => {
      const request = write({ 'Content-Type': type, Origin: ORIGIN });
      await expect(readWrite(schema, request)).rejects.toThrow('invalid_request');
    },
  );

  it.each(['not json', '{"name":1}', '{"name":"a","extra":true}', `"${'a'.repeat(70_000)}"`])(
    'refuses a bad body',
    async (body) => {
      const request = write({ ...json, Origin: ORIGIN }, body);
      await expect(readWrite(schema, request)).rejects.toThrow('invalid_request');
    },
  );
});

describe('respond', () => {
  it('SEC-WEB-03: answers are never cached and failures carry only a code', async () => {
    const answer = await respond(() => Promise.reject(new AdminApiError('conflict')));
    expect(answer.status).toBe(409);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    await expect(answer.json()).resolves.toEqual({ error: 'conflict' });
  });
});
