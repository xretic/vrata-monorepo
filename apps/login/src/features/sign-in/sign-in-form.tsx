// SPDX-License-Identifier: Apache-2.0
'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  passwordLoginRequest,
  type InteractionRedirect,
  type PasswordLoginRequest,
} from '@vrata/contracts/interaction';
import { Button, Field, Input, MailIcon, PasswordInput } from '@vrata/ui';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'use-intl';
import type { ApiFailure, ApiResult } from '../../shared/api/result';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';

export interface SignInFormProps {
  readonly signIn: (input: PasswordLoginRequest) => Promise<ApiResult<InteractionRedirect>>;
  readonly loginHint?: string | undefined;
  readonly onDone: (redirectTo: string) => void;
  readonly onFailure: (failure: ApiFailure) => void;
}

export function SignInForm({ signIn, loginHint = '', onDone, onFailure }: SignInFormProps) {
  const t = useTranslations('signIn');
  const common = useTranslations('common');
  const { busy, failure, run } = useAction(onFailure);
  const { register, handleSubmit, formState } = useForm<PasswordLoginRequest>({
    resolver: zodResolver(passwordLoginRequest),
    defaultValues: { email: loginHint, password: '' },
  });
  return (
    <form
      noValidate
      method="post"
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        void handleSubmit((input) =>
          run(
            () => signIn(input),
            (answer) => {
              onDone(answer.redirectTo);
            },
          ),
        )(event);
      }}
    >
      <FormError error={failure?.error} wrong={t('wrong')} />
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
      <Field
        label={common('password')}
        error={formState.errors.password ? common('passwordMissing') : undefined}
      >
        {(control) => (
          <PasswordInput
            {...control}
            {...register('password')}
            size="lg"
            autoComplete="current-password"
            showLabel={common('show')}
            hideLabel={common('hide')}
          />
        )}
      </Field>
      <Button type="submit" size="lg" disabled={busy}>
        {t('submit')}
      </Button>
    </form>
  );
}
