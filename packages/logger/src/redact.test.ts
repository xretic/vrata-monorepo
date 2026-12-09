// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { REDACTED, REDACTED_KEYS, isSensitiveKey, redactDeep } from './redact.js';

// Obviously fake, generated at runtime (tests rules).
const SENTINEL = `sentinel-${String(Date.now())}`;

function nest(key: string, levels: number): Record<string, unknown> {
  let value: Record<string, unknown> = { [key]: SENTINEL };
  for (let level = 0; level < levels; level += 1) value = { level: value };
  return value;
}

const toSnake = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

describe('redactDeep', () => {
  for (const key of REDACTED_KEYS) {
    describe(`SEC-DATA-03: ${key} never appears in output`, () => {
      it('at the top level', () => {
        expect(JSON.stringify(redactDeep({ [key]: SENTINEL })).includes(SENTINEL)).toBe(false);
      });

      it('nested five levels deep', () => {
        expect(JSON.stringify(redactDeep(nest(key, 5))).includes(SENTINEL)).toBe(false);
      });

      it('inside an array', () => {
        const record = redactDeep({ items: [{ [key]: SENTINEL }] });
        expect(JSON.stringify(record).includes(SENTINEL)).toBe(false);
      });

      it('in upper case and snake_case', () => {
        const variants = { [key.toUpperCase()]: SENTINEL, [toSnake(key)]: SENTINEL };
        expect(JSON.stringify(redactDeep(variants)).includes(SENTINEL)).toBe(false);
      });

      it('as an own property of an error', () => {
        const error = Object.assign(new Error('failed'), { [key]: SENTINEL });
        expect(JSON.stringify(redactDeep({ err: error })).includes(SENTINEL)).toBe(false);
      });
    });
  }

  it('replaces the value with the censor and keeps the key', () => {
    expect(redactDeep({ password: SENTINEL, user: 'alice' })).toEqual({
      password: REDACTED,
      user: 'alice',
    });
  });

  it('matches header spellings (Authorization, Set-Cookie, X-API-Key, client_secret)', () => {
    for (const key of [
      'Authorization',
      'Set-Cookie',
      'X-API-Key',
      'client_secret',
      'refresh-token',
    ]) {
      expect(isSensitiveKey(key)).toBe(true);
    }
    for (const key of ['user', 'realm', 'client_id', 'request_id', 'status']) {
      expect(isSensitiveKey(key)).toBe(false);
    }
  });

  it('SEC-DATA-03: redacts bearer tokens and JWTs under any key', () => {
    const jwt = ['eyJhbGciOiJFUzI1NiJ9', 'eyJzdWIiOiJ4In0', 'c2lnbmF0dXJl'].join('.');
    const record = redactDeep({ header: `Bearer ${SENTINEL}`, note: jwt, list: [jwt] });
    expect(record).toEqual({ header: REDACTED, note: REDACTED, list: [REDACTED] });
  });

  it('SEC-DATA-03: redacts bearer tokens and JWTs inside longer text, keeping the rest', () => {
    const jwt = ['eyJhbGciOiJFUzI1NiJ9', 'eyJzdWIiOiJ4In0', 'c2lnbmF0dXJl'].join('.');
    const record = redactDeep({
      message: `refresh failed for ${jwt} at step 2`,
      header: `upstream sent Authorization: Bearer ${SENTINEL}, retrying`,
      err: new Error(`bad token ${jwt}`),
    });
    expect(record['message']).toBe('refresh failed for [REDACTED] at step 2');
    expect(record['header']).toBe('upstream sent Authorization: Bearer [REDACTED], retrying');
    expect(JSON.stringify(record).includes(jwt)).toBe(false);
    expect(JSON.stringify(record).includes(SENTINEL)).toBe(false);
  });

  it('never dumps raw bytes', () => {
    expect(redactDeep({ key: new Uint8Array([1, 2, 3]), buf: new ArrayBuffer(4) })).toEqual({
      key: '[Binary]',
      buf: '[Binary]',
    });
  });

  it('keeps error type, message and stack', () => {
    const record = redactDeep({ err: new TypeError('bad input') });
    const err = record['err'] as Record<string, unknown>;
    expect(err['type']).toBe('TypeError');
    expect(err['message']).toBe('bad input');
    expect(typeof err['stack']).toBe('string');
  });

  it('uses toJSON of class instances (dates, config secrets)', () => {
    class SecretLike {
      readonly #value = SENTINEL;
      reveal(): string {
        return this.#value;
      }
      toJSON(): string {
        return '[REDACTED]';
      }
    }
    const date = new Date(0);
    expect(redactDeep({ when: date, db: { pass: new SecretLike() } })).toEqual({
      when: date.toISOString(),
      db: { pass: '[REDACTED]' },
    });
  });

  it('handles maps, sets, cycles and very deep structures', () => {
    const cyclic: Record<string, unknown> = { name: 'a' };
    cyclic['self'] = cyclic;
    const record = redactDeep({
      map: new Map([['token', SENTINEL]]),
      set: new Set([`Bearer ${SENTINEL}`]),
      cyclic,
      deep: nest('x', 20),
    });
    const text = JSON.stringify(record);
    expect(text.includes(SENTINEL)).toBe(false);
    expect(text.includes('[Circular]')).toBe(true);
    expect(text.includes('[Truncated]')).toBe(true);
  });

  it('does not modify its input', () => {
    const input = { password: SENTINEL, nested: { token: SENTINEL } };
    redactDeep(input);
    expect(input).toEqual({ password: SENTINEL, nested: { token: SENTINEL } });
  });
});
