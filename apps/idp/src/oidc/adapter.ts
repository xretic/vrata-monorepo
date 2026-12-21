// SPDX-License-Identifier: Apache-2.0
// The idp side of the oidc_payloads adapter. A code or refresh token consumed by two parallel
// requests is refused to the loser like a reused one (SEC-PROT-04/05): the database layer has
// already revoked the grant, this file only turns that into the protocol's `invalid_grant`.

import { AlreadyConsumedError, type OidcAdapter } from '@vrata/db';
import { errors } from 'oidc-provider';

export function refuseLostConsumeRace(
  adapter: OidcAdapter,
  onRace: (model: string) => void,
): OidcAdapter {
  return {
    ...adapter,
    async consume(id) {
      try {
        await adapter.consume(id);
      } catch (error) {
        if (!(error instanceof AlreadyConsumedError)) throw error;
        onRace(error.model);
        // A pushed authorization request is not a grant: upstream answers its reuse this way.
        if (error.model === 'PushedAuthorizationRequest') {
          throw new errors.InvalidRequestUri('request_uri already used');
        }
        throw new errors.InvalidGrant('grant already used');
      }
    },
  };
}
