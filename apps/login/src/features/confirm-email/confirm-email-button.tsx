// SPDX-License-Identifier: Apache-2.0
'use client';

import type { EmailVerified } from '@vrata/contracts/interaction';
import { Button } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import type { ApiFailure, ApiResult } from '../../shared/api/result';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';

export interface ConfirmEmailButtonProps {
  readonly verify: () => Promise<ApiResult<EmailVerified>>;
  readonly onDone: () => void;
  readonly onFailure: (failure: ApiFailure) => void;
}

/**
 * A button, not an automatic request: mail scanners open links and some run scripts, and the
 * link works only once (SEC-AUTH-06).
 */
export function ConfirmEmailButton({ verify, onDone, onFailure }: ConfirmEmailButtonProps) {
  const t = useTranslations('verify');
  const { busy, failure, run } = useAction(onFailure);
  return (
    <>
      <FormError error={failure?.error} />
      <Button size="lg" disabled={busy} onClick={() => void run(verify, onDone)}>
        {t('submit')}
      </Button>
    </>
  );
}
