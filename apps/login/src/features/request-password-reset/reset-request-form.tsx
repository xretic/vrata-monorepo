// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { passwordResetRequest, type RegisterAccepted } from '@vrata/contracts/interaction';
import { Button, Field, Input, MailIcon } from '@vrata/ui';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import type { ApiResult } from '../../shared/api/result';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';

export interface ResetRequestFormProps {
  readonly requestReset: (email: string) => Promise<ApiResult<RegisterAccepted>>;
  readonly onDone: (email: string) => void;
}

export function ResetRequestForm({ requestReset, onDone }: ResetRequestFormProps) {
  const t = useTranslations('forgot');
  const common = useTranslations('common');
  const { busy, failure, run } = useAction();
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(passwordResetRequest),
    defaultValues: { email: '' },
  });
  return (
    <form
      noValidate
      method="post"
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        void handleSubmit(({ email }) =>
          run(
            () => requestReset(email),
            () => {
              onDone(email);
            },
          ),
        )(event);
      }}
    >
      <FormError error={failure?.error} />
      <Field
        label={common('email')}
        error={formState.errors.email ? common('emailInvalid') : undefined}
      >
        {(control) => (
          <Input
            {...control}
            {...register('email')}
            size="lg"
            icon={MailIcon}
            type="email"
            autoComplete="username"
          />
        )}
      </Field>
      <Button type="submit" size="lg" disabled={busy}>
        {t('submit')}
      </Button>
    </form>
  );
}
