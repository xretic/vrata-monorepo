// SPDX-License-Identifier: Apache-2.0
// Enough people, applications and events to try lists, search and paging by hand.
import type { ClientResponse } from '@vrata/contracts/admin';

const FIRST = [
  'Anna',
  'Boris',
  'Clara',
  'David',
  'Elena',
  'Filip',
  'Greta',
  'Hugo',
  'Ivana',
  'Jan',
];
const LAST = ['Horák', 'Melnyk', 'Schneider', 'Dubois', 'Svoboda', 'Shevchenko'];

const day = (index: number) => new Date(Date.UTC(2026, 8, 1 + index, 9, 30)).toISOString();

/** 60 people; every 9th is disabled and every 7th has not confirmed the address. */
export const SAMPLE_PEOPLE = LAST.flatMap((last, row) =>
  FIRST.map((first, column) => {
    const index = row * FIRST.length + column;
    const plain = `${first}.${last}`.normalize('NFD').replace(/[^A-Za-z.]/g, '');
    const verified = index % 7 !== 6;
    return {
      name: `${first} ${last}`,
      email: `${plain.toLowerCase()}@example.test`,
      verified,
      disabled: index % 9 === 8,
      createdAt: day(index),
      lastLoginAt: verified ? day(index + 30) : null,
    };
  }),
);

const WEB = ['authorization_code', 'refresh_token'];
const client = (
  clientId: string,
  name: string,
  type: ClientResponse['type'],
  firstParty: boolean,
  redirectUris: string[],
  grantTypes = WEB,
): ClientResponse => ({
  clientId,
  name,
  type,
  firstParty,
  redirectUris,
  postLogoutRedirectUris: [],
  grantTypes,
  createdAt: day(3),
  updatedAt: day(20),
});

export const SAMPLE_CLIENTS = [
  client('billing-sync', 'Invoice export', 'confidential', true, [], ['client_credentials']),
  client('customer-portal', 'Customer portal', 'public', true, ['https://my.example.com/callback']),
  client('mobile', 'Mobile app', 'public', true, ['https://app.example.com/signed-in']),
  client('partner-reports', 'Partner reports', 'confidential', false, [
    'https://reports.example.org/oidc/callback',
    'https://staging.reports.example.org/oidc/callback',
  ]),
  client('shop', 'Shop', 'confidential', false, ['https://shop.example.com/callback']),
];

/** Oldest first; `person` is an index into the people above. */
export const SAMPLE_EVENTS = Array.from({ length: 120 }, (_, index) => {
  const kinds = [
    'user.login',
    'user.login',
    'user.registered',
    'user.password_reset',
    'user.login',
  ];
  const failed = index % 5 === 4;
  return {
    action: kinds[index % kinds.length] ?? 'user.login',
    person: index % SAMPLE_PEOPLE.length,
    occurredAt: new Date(Date.UTC(2026, 11, 1) + index * 3_600_000).toISOString(),
    outcome: failed ? 'failure' : 'success',
    details: failed ? { reason: 'wrong_password' } : {},
  };
});
