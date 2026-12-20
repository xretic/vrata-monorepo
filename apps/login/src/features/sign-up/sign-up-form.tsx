// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  registerRequest,
  type RegisterAccepted,
  type RegisterRequest,
} from '@vrata/contracts/interaction';
import { Button, Field, FieldError, Input, MailIcon } from '@vrata/ui';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import type { ApiFailure, ApiResult } from '../../shared/api/result';
import { newPasswordSchema, weakReason } from '../../shared/lib/new-password-schema';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';
import { NewPasswordField } from '../../shared/ui/new-password-field';

export interface SignUpFormProps {
  readonly register: (input: RegisterRequest) => Promise<ApiResult<RegisterAccepted>>;
  readonly minPasswordLength: number;
  readonly onDone: (email: string) => void;
  readonly onFailure: (failure: ApiFailure) => void;
}

export function SignUpForm({ register, minPasswordLength, onDone, onFailure }: SignUpFormProps) {
  const t = useTranslations('signUp');
  const common = useTranslations('common');
  const { busy, failure, run } = useAction(onFailure);
  const [schema] = useState(() =>
    registerRequest.extend({ password: newPasswordSchema(minPasswordLength) }),
  );
  const form = useForm<RegisterRequest>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });
  const password = useWatch({ control: form.control, name: 'password' });
  const { errors } = form.formState;
  return (
    <form
      noValidate
      method="post"
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        void form.handleSubmit((input) =>
          run(
            () => register(input),
            () => {
              onDone(input.email);
            },
          ),
        )(event);
      }}
    >
      {failure?.error === 'not_found' && <FieldError>{t('closed')}</FieldError>}
      {failure?.error !== 'not_found' && failure?.error !== 'weak_password' && (
        <FormError error={failure?.error} />
      )}
      <Field label={common('email')} error={errors.email ? common('emailInvalid') : undefined}>
        {(control) => (
          <Input
            {...control}
            {...form.register('email')}
            size="lg"
            icon={MailIcon}
            type="email"
            autoComplete="username"
          />
        )}
      </Field>
      <NewPasswordField
        {...form.register('password')}
        label={common('password')}
        current={password}
        minLength={minPasswordLength}
        problem={weakReason(errors.password?.message) ?? failure?.reason}
      />
      <Button type="submit" size="lg" disabled={busy}>
        {t('submit')}
      </Button>
    </form>
  );
}
