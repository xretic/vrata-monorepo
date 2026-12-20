// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button, CopyIcon, DoneIcon, Field, Input } from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

export interface CopyFieldProps {
  readonly label: string;
  readonly value: string;
}

/** A read-only value with a copy button. The clipboard may be blocked, so it stays selectable. */
export function CopyField({ label, value }: CopyFieldProps) {
  const t = useTranslations('common');
  const [copied, setCopied] = useState(false);
  return (
    <Field label={label}>
      {(control) => (
        <div className="flex flex-wrap gap-2">
          <Input
            {...control}
            mono
            readOnly
            autoComplete="off"
            value={value}
            className="flex-1 basis-56"
          />
          <Button
            variant="outline"
            onClick={() => {
              navigator.clipboard.writeText(value).then(
                () => {
                  setCopied(true);
                },
                () => {
                  setCopied(false);
                },
              );
            }}
          >
            {copied ? <DoneIcon className="size-[18px]" /> : <CopyIcon className="size-[18px]" />}
            {copied ? t('copied') : t('copy')}
          </Button>
        </div>
      )}
    </Field>
  );
}
