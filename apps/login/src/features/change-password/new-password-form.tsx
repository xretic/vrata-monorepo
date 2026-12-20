// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PasswordChanged } from '@vrata/contracts/interaction';
import { Button } from '@vrata/ui';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import type { ApiFailure, ApiResult } from '../../shared/api/result';
import { newPasswordSchema, weakReason } from '../../shared/lib/new-password-schema';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';
import { NewPasswordField } from '../../shared/ui/new-password-field';

export interface NewPasswordFormProps {
  readonly save: (password: string) => Promise<ApiResult<PasswordChanged>>;
  readonly minPasswordLength: number;
  readonly onDone: () => void;
  readonly onFailure: (failure: ApiFailure) => void;
}

export function NewPasswordForm({
  save,
  minPasswordLength,
  onDone,
  onFailure,
}: NewPasswordFormProps) {
  const t = useTranslations('reset');
  const label = useTranslations('newPassword')('label');
  const { busy, failure, run } = useAction(onFailure);
  const [schema] = useState(() => z.object({ password: newPasswordSchema(minPasswordLength) }));
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { password: '' } });
  const password = useWatch({ control: form.control, name: 'password' });
  return (
    <form
      noValidate
      method="post"
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        void form.handleSubmit((input) => run(() => save(input.password), onDone))(event);
      }}
    >
      {failure?.error !== 'weak_password' && <FormError error={failure?.error} />}
      <NewPasswordField
        {...form.register('password')}
        label={label}
        current={password}
        minLength={minPasswordLength}
        problem={weakReason(form.formState.errors.password?.message) ?? failure?.reason}
      />
      <Button type="submit" size="lg" disabled={busy}>
        {t('submit')}
      </Button>
    </form>
  );
}
