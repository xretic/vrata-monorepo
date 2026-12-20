// SPDX-License-Identifier: Apache-2.0
import type { ClientResponse } from '@vrata/contracts/admin';
import { describe, expect, it } from 'vitest';
import { createDraftStore, isDirty } from './draft-store';
import { canSave, draftProblems } from './problems';

const client: ClientResponse = {
  clientId: 'partner-reports',
  name: 'Partner reports',
  type: 'confidential',
  firstParty: false,
  redirectUris: ['https://a.example.com/cb', 'https://b.example.com/cb'],
  postLogoutRedirectUris: [],
  grantTypes: ['authorization_code'],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('application draft', () => {
  it('is dirty only while it differs from what is saved', () => {
    const store = createDraftStore(client);
    expect(isDirty(store.getState())).toBe(false);
    store.getState().setName('Reports');
    expect(isDirty(store.getState())).toBe(true);
    store.getState().setName('Partner reports');
    expect(isDirty(store.getState())).toBe(false);
  });

  it('edits, adds and removes addresses without mixing them up', () => {
    const store = createDraftStore(client);
    store.getState().removeUri(0);
    store.getState().addUri('https://c.example.com/cb');
    store.getState().setUri(1, 'https://b2.example.com/cb');
    expect(store.getState().uris.map(({ value }) => value)).toEqual([
      'https://b2.example.com/cb',
      'https://c.example.com/cb',
    ]);
    store.getState().discard();
    expect(store.getState().uris.map(({ value }) => value)).toEqual(client.redirectUris);
  });

  it('starts from what the server stored after a save', () => {
    const store = createDraftStore(client);
    store.getState().setName('Reports');
    store.getState().commit({ ...client, name: 'Reports' });
    expect(isDirty(store.getState())).toBe(false);
    expect(store.getState().justSaved).toBe(true);
    store.getState().setName('Other');
    expect(store.getState().justSaved).toBe(false);
  });

  it('does not share edits between two stores', () => {
    const [one, two] = [createDraftStore(client), createDraftStore(client)];
    one.getState().setName('Changed');
    expect(two.getState().name).toBe('Partner reports');
  });

  it('names what blocks a save', () => {
    const store = createDraftStore(client);
    expect(canSave(draftProblems(store.getState()))).toBe(true);
    store.getState().setUri(1, 'https://a.example.com/cb');
    expect(draftProblems(store.getState()).uris.get(1)).toBe('duplicate');
    store.getState().setUri(1, 'http://b.example.com');
    expect(draftProblems(store.getState()).uris.get(1)).toBe('scheme');
    store.getState().removeUri(1);
    store.getState().removeUri(0);
    expect(draftProblems(store.getState()).noUris).toBe(true);
    const service = createDraftStore({
      ...client,
      redirectUris: [],
      grantTypes: ['client_credentials'],
    });
    expect(canSave(draftProblems(service.getState()))).toBe(true);
  });
});
