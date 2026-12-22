// SPDX-License-Identifier: Apache-2.0
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateSigningKey, jwkThumbprint } from './signing-keys.js';

describe('generateSigningKey', () => {
  it.each(['RS256', 'ES256'] as const)(
    'SEC-PROT-08: %s key pair signs and verifies',
    async (alg) => {
      const key = await generateSigningKey(alg);
      expect(key.alg).toBe(alg);
      expect(key.privateJwk).toMatchObject({ kid: key.kid, alg, use: 'sig' });
      expect(key.publicJwk).toMatchObject({ kid: key.kid, alg, use: 'sig' });
      // The public JWK carries no private member.
      for (const member of ['d', 'p', 'q', 'dp', 'dq', 'qi'])
        expect(key.publicJwk).not.toHaveProperty(member);
      expect(key.privateJwk).toHaveProperty('d');

      const data = Buffer.from('header.payload');
      const privateKey = createPrivateKey({ key: { ...key.privateJwk }, format: 'jwk' });
      const publicKey = createPublicKey({ key: { ...key.publicJwk }, format: 'jwk' });
      const options = alg === 'ES256' ? { dsaEncoding: 'ieee-p1363' as const } : {};
      const signature = sign('sha256', data, { key: privateKey, ...options });
      expect(verify('sha256', data, { key: publicKey, ...options }, signature)).toBe(true);
      expect(
        verify('sha256', Buffer.from('other'), { key: publicKey, ...options }, signature),
      ).toBe(false);
    },
  );

  it('uses a 3072-bit RSA modulus and the P-256 curve', async () => {
    const rsa = await generateSigningKey('RS256');
    expect(Buffer.from(rsa.publicJwk['n'] ?? '', 'base64url').length * 8).toBe(3_072);
    expect(rsa.publicJwk['e']).toBe('AQAB');
    const ec = await generateSigningKey('ES256');
    expect(ec.publicJwk).toMatchObject({ kty: 'EC', crv: 'P-256' });
  });

  it('gives every key a different kid', async () => {
    const kids = new Set(
      await Promise.all([1, 2, 3].map(async () => (await generateSigningKey('ES256')).kid)),
    );
    expect(kids.size).toBe(3);
  });

  it('refuses any other algorithm', async () => {
    await expect(generateSigningKey('HS256' as 'RS256')).rejects.toThrow(
      new TypeError('generateSigningKey: alg must be RS256 or ES256'),
    );
  });
});

describe('jwkThumbprint', () => {
  it('matches the RFC 7638 §3.1 example', () => {
    const jwk = {
      kty: 'RSA',
      n: '0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw',
      e: 'AQAB',
      alg: 'RS256',
      kid: '2011-04-29',
    };
    expect(jwkThumbprint(jwk)).toBe('NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs');
  });

  it('ignores members outside the thumbprint set', async () => {
    const key = await generateSigningKey('ES256');
    expect(jwkThumbprint({ ...key.publicJwk, kid: 'other', use: 'enc' })).toBe(key.kid);
  });

  it.each([
    [{ kty: 'oct', k: 'x' }, 'jwkThumbprint: kty must be RSA or EC'],
    [{ crv: 'P-256' }, 'jwkThumbprint: kty must be RSA or EC'],
    [{ kty: 'toString' }, 'jwkThumbprint: kty must be RSA or EC'],
    [{ kty: 'EC', crv: 'P-256', x: 'a' }, 'jwkThumbprint: missing member y'],
  ])('refuses %j', (jwk, message) => {
    expect(() => jwkThumbprint(jwk)).toThrow(new TypeError(message));
  });
});
