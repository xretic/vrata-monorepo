// SPDX-License-Identifier: Apache-2.0
'use client';

import type { InteractionRedirect } from '@vrata/contracts/interaction';
import {
  Button,
  ClockIcon,
  IconTile,
  IdentityIcon,
  KeyIcon,
  MailIcon,
  ProfileIcon,
  type IconTileProps,
} from '@vrata/ui';
import { useTranslations } from 'use-intl';
import type { ApiFailure, ApiResult } from '../../shared/api/result';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';

export interface ConsentFormProps {
  readonly scopes: readonly string[];
  readonly allow: () => Promise<ApiResult<InteractionRedirect>>;
  readonly deny: () => Promise<ApiResult<InteractionRedirect>>;
  readonly onAllowed: (redirectTo: string) => void;
  readonly onDenied: (redirectTo: string) => void;
  readonly onFailure: (failure: ApiFailure) => void;
}

const PICTURES: ReadonlyMap<string, IconTileProps> = new Map([
  ['openid', { icon: IdentityIcon, tone: 'green' }],
  ['profile', { icon: ProfileIcon, tone: 'violet' }],
  ['email', { icon: MailIcon, tone: 'blue' }],
  ['offline_access', { icon: ClockIcon, tone: 'amber' }],
]);
const UNKNOWN: IconTileProps = { icon: KeyIcon, tone: 'neutral' };

export function ConsentForm({
  scopes,
  allow,
  deny,
  onAllowed,
  onDenied,
  onFailure,
}: ConsentFormProps) {
  const t = useTranslations('consent');
  const { busy, failure, run } = useAction(onFailure);
  // Every requested scope is listed: hiding one the user does not know would mislead them.
  const describe = (scope: string) => {
    switch (scope) {
      case 'email':
      case 'profile':
      case 'openid':
        return t(scope);
      case 'offline_access':
        return t('offline');
      default:
        return t('other', { scope });
    }
  };
  return (
    <>
      <ul className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 font-medium">
        {scopes.map((scope) => (
          <li key={scope} className="flex items-center gap-3.5">
            <IconTile {...(PICTURES.get(scope) ?? UNKNOWN)} />
            <span className="min-w-0 wrap-anywhere">{describe(scope)}</span>
          </li>
        ))}
      </ul>
      <FormError error={failure?.error} />
      <div className="flex flex-col gap-3">
        <Button
          size="lg"
          disabled={busy}
          onClick={() =>
            void run(allow, (answer) => {
              onAllowed(answer.redirectTo);
            })
          }
        >
          {t('allow')}
        </Button>
        <Button
          size="lg"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void run(deny, (answer) => {
              onDenied(answer.redirectTo);
            })
          }
        >
          {t('deny')}
        </Button>
      </div>
    </>
  );
}
