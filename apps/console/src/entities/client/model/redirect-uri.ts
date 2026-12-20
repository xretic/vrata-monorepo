// SPDX-License-Identifier: Apache-2.0
import { redirectUri } from '@vrata/contracts/admin';

export type RedirectUriProblem =
  'wildcard' | 'notUrl' | 'scheme' | 'fragment' | 'credentials' | 'tooLong';

/**
 * Says what is wrong with an address, in the order a person would fix it. The contract decides
 * (SEC-PROT-03): whatever it refuses is a problem here too, even without a precise reason.
 */
export function redirectUriProblem(value: string): RedirectUriProblem | undefined {
  if (redirectUri.safeParse(value).success) return undefined;
  if (value.length > 2048) return 'tooLong';
  if (value.includes('*')) return 'wildcard';
  if (!URL.canParse(value)) return 'notUrl';
  const url = new URL(value);
  if (url.protocol !== 'https:') return 'scheme';
  if (value.includes('#')) return 'fragment';
  if (url.username !== '' || url.password !== '') return 'credentials';
  return 'notUrl';
}
