// SPDX-License-Identifier: Apache-2.0
import type { ClientResponse } from '@vrata/contracts/admin';

/** What the console calls a client: the API has a type and grant types instead. */
export type ClientKind = 'server' | 'public' | 'service';

export function clientKind({
  type,
  grantTypes,
}: Pick<ClientResponse, 'type' | 'grantTypes'>): ClientKind {
  if (!grantTypes.includes('authorization_code')) return 'service';
  return type === 'public' ? 'public' : 'server';
}
