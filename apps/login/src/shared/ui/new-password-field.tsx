// SPDX-License-Identifier: Apache-2.0
'use client';

import type { WeakPassword } from '@vrata/contracts/interaction';
import { Field, PasswordInput } from '@vrata/ui';
import type { ComponentProps } from 'react';
import { useTranslations } from 'use-intl';
import { passwordLength } from '../lib/password-length';

export interface NewPasswordFieldProps extends Pick<
  ComponentProps<'input'>,
  'name' | 'onBlur' | 'onChange' | 'ref'
> {
  readonly label: string;
  /** What is typed so far, for the length hint. */
  readonly current: string;
  /** The realm's minimum. A hint only: the server decides (SEC-AUTH-02). */
  readonly minLength: number;
  readonly problem?: WeakPassword['reason'] | undefined;
}

export function NewPasswordField({
  label,
  current,
  minLength,
  problem,
  ...input
}: NewPasswordFieldProps) {
  const t = useTranslations('newPassword');
  const common = useTranslations('common');
  const left = minLength - passwordLength(current);
  const problems: Record<WeakPassword['reason'], string> = {
    too_short: t('tooShort', { count: minLength }),
    too_long: t('tooLong'),
    blocklisted: t('blocklisted'),
    same_as_previous: t('sameAsPrevious'),
  };
  const progress = left > 0 ? t('left', { count: left }) : t('enough');
  return (
    <Field
      label={label}
      hint={current === '' ? t('hint', { count: minLength }) : progress}
      error={problem === undefined ? undefined : problems[problem]}
    >
      {(control) => (
        <PasswordInput
          {...control}
          {...input}
          size="lg"
          autoComplete="new-password"
          showLabel={common('show')}
          hideLabel={common('hide')}
        />
      )}
    </Field>
  );
}
