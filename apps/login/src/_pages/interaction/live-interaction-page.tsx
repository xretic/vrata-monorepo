// SPDX-License-Identifier: Apache-2.0
'use client';

import type { InteractionDetails } from '@vrata/contracts/interaction';
import { useState } from 'react';
import { httpAccountApi } from '../../shared/api/account-api';
import { httpInteractionApi } from '../../shared/api/interaction-api';
import { MIN_PASSWORD_LENGTH } from '../../shared/lib/password-length';
import { followRedirect } from '../../shared/lib/navigate';
import { InteractionPage } from './interaction-page';
import { promptOf, scopesOf } from './prompt';

export interface LiveInteractionPageProps {
  readonly realm: string;
  readonly uid: string;
  /** `undefined`: the interaction has expired or belongs to another browser. */
  readonly details: InteractionDetails | undefined;
}

export function LiveInteractionPage({ realm, uid, details }: LiveInteractionPageProps) {
  const [api] = useState(() => httpInteractionApi(realm, uid));
  const [account] = useState(() => httpAccountApi(realm));
  return (
    <InteractionPage
      prompt={promptOf(details)}
      appName={details?.client.clientName ?? details?.client.clientId ?? ''}
      scopes={scopesOf(details)}
      loginHint={details?.params.loginHint}
      // Administrators are never self-registered (SEC-AUTH-11). In other realms the idp answers
      // `not_found` when registration is closed, and the form says so.
      canSignUp={realm !== 'system'}
      minPasswordLength={MIN_PASSWORD_LENGTH}
      api={api}
      account={account}
      navigate={followRedirect}
    />
  );
}
