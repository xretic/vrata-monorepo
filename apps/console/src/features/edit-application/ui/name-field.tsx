// SPDX-License-Identifier: Apache-2.0
'use client';

import { Field, Input } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { useDraft } from '../model/draft-context';

export interface NameFieldProps {
  readonly readOnly: boolean;
}

export function NameField({ readOnly }: NameFieldProps) {
  const t = useTranslations('application');
  const name = useDraft((draft) => draft.name);
  const setName = useDraft((draft) => draft.setName);
  return (
    <Field label={t('name')} error={name.trim() === '' ? t('nameMissing') : undefined}>
      {(control) => (
        <Input
          {...control}
          value={name}
          maxLength={100}
          readOnly={readOnly}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      )}
    </Field>
  );
}
