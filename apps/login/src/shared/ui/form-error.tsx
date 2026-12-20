// SPDX-License-Identifier: Apache-2.0
'use client';

import { FieldError } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import type { ApiErrorCode } from '../api/result';

export interface FormErrorProps {
  readonly error: ApiErrorCode | undefined;
  /** What `invalid_credentials` means in this step. */
  readonly wrong?: string | undefined;
}

/** One general message per kind of failure (SEC-AUTH-03: never says what exactly was wrong). */
export function FormError({ error, wrong }: FormErrorProps) {
  const t = useTranslations('common');
  if (error === undefined) return null;
  if (error === 'invalid_credentials' && wrong !== undefined) {
    return <FieldError>{wrong}</FieldError>;
  }
  if (error === 'rate_limited') return <FieldError>{t('tooMany')}</FieldError>;
  if (error === 'unavailable') return <FieldError>{t('unavailable')}</FieldError>;
  return <FieldError>{t('failed')}</FieldError>;
}
