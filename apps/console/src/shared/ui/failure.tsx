// SPDX-License-Identifier: Apache-2.0
'use client';

import { FieldError } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { bffErrorCode } from '../api/call-bff';

export interface FailureProps {
  /** What a call to the BFF threw; `null` and `undefined` render nothing. */
  readonly error: unknown;
}

export function Failure({ error }: FailureProps) {
  const t = useTranslations('common.errors');
  if (error === null || error === undefined) return null;
  return <FieldError>{t(bffErrorCode(error))}</FieldError>;
}
