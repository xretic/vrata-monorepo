// SPDX-License-Identifier: Apache-2.0
import { clientCreateRequest } from '@vrata/contracts/admin';
import { describe, expect, it } from 'vitest';
import { newApplicationSchema, toCreateRequest, type NewApplication } from './form';

const input: NewApplication = {
  kind: 'server',
  name: 'Warehouse',
  clientId: 'warehouse',
  uri: 'https://warehouse.example.com/callback',
  ownApp: false,
};

describe('new application', () => {
  it.each(['server', 'public', 'service'] as const)(
    'admin-api accepts a %s application',
    (kind) => {
      const request = toCreateRequest({ ...input, kind });
      expect(clientCreateRequest.parse(request)).toEqual(request);
    },
  );

  it('only a service goes without a redirect URI', () => {
    const issues = (kind: NewApplication['kind']) =>
      newApplicationSchema.safeParse({ ...input, kind, uri: '' }).error?.issues;
    expect(issues('service')).toBeUndefined();
    expect(issues('server')?.[0]).toMatchObject({ path: ['uri'], message: 'notUrl' });
    expect(toCreateRequest({ ...input, kind: 'service' }).redirectUris).toEqual([]);
  });

  it('asks for consent unless the administrator says the application is ours', () => {
    expect(toCreateRequest(input).firstParty).toBe(false);
    expect(toCreateRequest({ ...input, ownApp: true }).firstParty).toBe(true);
  });
});
