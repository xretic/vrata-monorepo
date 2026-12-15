// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TTL,
  buildProviderConfiguration,
  clientBasedCORS,
  cookieNames,
  realmIssuer,
  renderError,
  type RealmProviderInput,
  validateExtraClientMetadata,
} from './configuration.js';
import { memoryAdapter } from './test-support.js';

const input: RealmProviderInput = {
  realm: 'acme',
  publicAuthUrl: 'https://auth.example.test',
  cookieKeys: ['test-cookie-key-generated-at-runtime-0123456789'],
  jwks: [{ kty: 'EC', crv: 'P-256', x: 'x', y: 'y', d: 'd', kid: 'k', alg: 'ES256' }],
  adapter: memoryAdapter,
  findAccount: () => undefined,
};

describe('buildProviderConfiguration', () => {
  it('SEC-PROT-09: the issuer is built from configuration only', () => {
    expect(realmIssuer('https://auth.example.test', 'acme')).toBe(
      'https://auth.example.test/realms/acme',
    );
  });

  it('pins the protocol options (apps/idp/AGENTS.md)', () => {
    const config = buildProviderConfiguration(input);
    expect(config.responseTypes).toEqual(['code']);
    expect(config.features?.devInteractions?.enabled).toBe(false);
    expect(config.features?.registration?.enabled).toBe(false);
    expect(config.allowOmittingSingleRegisteredRedirectUri).toBe(false);
    expect(config.ttl).toMatchObject({ AccessToken: 300, AuthorizationCode: 60 });
    expect(config.cookies?.names).toEqual(cookieNames('acme'));
    expect(cookieNames('acme').session).toBe('__Host-vrata-acme-session');
  });

  it('accepts per-realm TTL overrides', () => {
    const config = buildProviderConfiguration({ ...input, ttl: { Session: 1_800 } });
    expect(config.ttl).toMatchObject({ ...DEFAULT_TTL, Session: 1_800 });
  });

  it.each([
    [{ cookieKeys: [] }, 'buildProviderConfiguration: cookie keys are required'],
    [{ jwks: [] }, 'buildProviderConfiguration: signing keys are required'],
    [
      { jwks: [{ kty: 'oct', k: 'k', alg: 'HS256' }] },
      'buildProviderConfiguration: signing key algorithm is not allowed',
    ],
    [
      { jwks: [{ kty: 'EC', crv: 'P-256' }] },
      'buildProviderConfiguration: signing key algorithm is not allowed',
    ],
  ])('SEC-PROT-08: refuses %j', (override, message) => {
    expect(() => buildProviderConfiguration({ ...input, ...override })).toThrow(
      new TypeError(message),
    );
  });

  it('SEC-AUTH-11: the system realm cannot be configured without required MFA', () => {
    const hasFactor = () => Promise.resolve(false);
    for (const mfa of [undefined, { required: false, hasFactor }]) {
      expect(() =>
        buildProviderConfiguration({
          ...input,
          realm: 'system',
          ...(mfa === undefined ? {} : { mfa }),
        }),
      ).toThrow(new TypeError('buildProviderConfiguration: the system realm requires MFA'));
    }
    const config = buildProviderConfiguration({
      ...input,
      realm: 'system',
      mfa: { required: true, hasFactor },
    });
    expect(config.interactions?.policy?.map((prompt) => prompt.name)).toEqual([
      'login',
      'mfa',
      'consent',
    ]);
    expect(config.acrValues).toEqual(['vrata:loa:1', 'vrata:loa:2']);
    expect(config.claims?.['openid']).toEqual(['sub', 'acr', 'amr']);
  });
});

describe('clientBasedCORS', () => {
  const ctx = {} as Parameters<typeof clientBasedCORS>[0];
  const client = {
    redirectUris: ['https://app.example.test/callback', 'not a url', 'com.example.app:/cb'],
  };

  it('allows exactly the origins of registered redirect URIs', () => {
    expect(clientBasedCORS(ctx, 'https://app.example.test', client)).toBe(true);
    expect(clientBasedCORS(ctx, 'https://app.example.test.evil.example', client)).toBe(false);
    expect(clientBasedCORS(ctx, 'http://app.example.test', client)).toBe(false);
    expect(clientBasedCORS(ctx, 'https://evil.example', client)).toBe(false);
    expect(clientBasedCORS(ctx, 'null', client)).toBe(false);
    expect(clientBasedCORS(ctx, 'https://app.example.test', {})).toBe(false);
  });
});

describe('renderError', () => {
  function render(error: unknown) {
    const ctx = { type: '', body: '' };
    renderError(
      ctx as unknown as Parameters<typeof renderError>[0],
      { error } as Parameters<typeof renderError>[1],
    );
    return ctx;
  }

  it('shows a plain OAuth error code', () => {
    const ctx = render('invalid_request');
    expect(ctx.type).toBe('html');
    expect(ctx.body).toContain('<code>invalid_request</code>');
  });

  it.each(['<script>', 'Invalid', '', 'x'.repeat(65), 42])(
    'replaces %j with server_error',
    (error) => {
      const ctx = render(error);
      expect(ctx.body).toContain('<code>server_error</code>');
      expect(ctx.body).not.toContain('<script>');
    },
  );
});

describe('validateExtraClientMetadata', () => {
  it('accepts a boolean first_party and refuses anything else', () => {
    expect(() => {
      validateExtraClientMetadata(undefined, 'first_party', true);
    }).not.toThrow();
    expect(() => {
      validateExtraClientMetadata(undefined, 'first_party', undefined);
    }).not.toThrow();
    expect(() => {
      validateExtraClientMetadata(undefined, 'first_party', 'yes');
    }).toThrow(expect.objectContaining({ error_description: 'first_party must be a boolean' }));
  });
});
