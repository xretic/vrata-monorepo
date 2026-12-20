// SPDX-License-Identifier: Apache-2.0
'use client';

import type { InteractionRedirect } from '@vrata/contracts/interaction';
import { Button, OTP_LENGTH, OtpInput } from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import type { ApiFailure, ApiResult } from '../../shared/api/result';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';

export interface CodeFormProps {
  readonly confirmCode: (code: string) => Promise<ApiResult<InteractionRedirect>>;
  readonly onDone: (redirectTo: string) => void;
  readonly onFailure: (failure: ApiFailure) => void;
}

/** Six digits from an authenticator app, for signing in and for finishing the set-up. */
export function CodeForm({ confirmCode, onDone, onFailure }: CodeFormProps) {
  const t = useTranslations('code');
  const [code, setCode] = useState('');
  const { busy, failure, run } = useAction((result) => {
    // A code works once, so a refused one is never worth editing.
    if (result.error === 'invalid_credentials') setCode('');
    onFailure(result);
  });
  return (
    <form
      noValidate
      method="post"
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(
          () => confirmCode(code),
          (answer) => {
            onDone(answer.redirectTo);
          },
        );
      }}
    >
      <FormError error={failure?.error} wrong={t('wrong')} />
      <OtpInput
        name="code"
        aria-label={t('label')}
        aria-invalid={failure?.error === 'invalid_credentials' && code === '' ? true : undefined}
        value={code}
        onValueChange={setCode}
      />
      <Button type="submit" size="lg" disabled={busy || code.length < OTP_LENGTH}>
        {t('submit')}
      </Button>
    </form>
  );
}
