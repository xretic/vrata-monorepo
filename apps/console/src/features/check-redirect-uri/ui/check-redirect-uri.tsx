// SPDX-License-Identifier: Apache-2.0
'use client';

import { AddIcon, Button, Field, FieldError, Input, LinkIcon, SuccessIcon } from '@vrata/ui';
import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';
import { redirectUriProblem } from '../../../entities/client';
import { compareUri } from '../model/compare';
import { Difference } from './difference';

export interface CheckRedirectUriProps {
  readonly saved: readonly string[];
  /** Missing when the administrator may not change the application. */
  readonly onAdd?: ((uri: string) => void) | undefined;
}

/** Finds the first character where a refused redirect_uri differs from a saved one. */
export function CheckRedirectUri({ saved, onAdd }: CheckRedirectUriProps) {
  const t = useTranslations('check');
  const problemText = useTranslations('uriProblem');
  const id = useId();
  const [input, setInput] = useState('');
  const sent = input.trim();
  const result = compareUri(sent, saved);
  const unknown = result.kind === 'different' || result.kind === 'alone';
  const problem = unknown ? redirectUriProblem(sent) : undefined;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-4">
        {t('title')}
      </h2>
      <Field label={t('label')}>
        {(control) => (
          <Input
            {...control}
            mono
            icon={LinkIcon}
            autoComplete="off"
            value={input}
            placeholder={t('placeholder')}
            onChange={(event) => {
              setInput(event.target.value);
            }}
          />
        )}
      </Field>
      <div aria-live="polite" className="mt-5">
        {result.kind === 'empty' && <p className="text-muted-foreground">{t('empty')}</p>}
        {result.kind === 'match' && (
          <>
            <p className="flex items-center gap-2 text-xl font-semibold text-primary">
              <SuccessIcon className="size-6 flex-none" />
              {t('match')}
            </p>
            <p className="mt-1 text-muted-foreground">{t('matchText')}</p>
          </>
        )}
        {result.kind === 'different' && <Difference difference={result.difference} />}
        {problem !== undefined && (
          <div className="mt-3">
            <FieldError>{problemText(problem)}</FieldError>
          </div>
        )}
        {unknown && problem === undefined && onAdd !== undefined && (
          <>
            <p className="mt-4.5 mb-3 max-w-[58ch] text-muted-foreground">{t('advice')}</p>
            <Button
              variant="outline"
              onClick={() => {
                onAdd(sent);
              }}
            >
              <AddIcon className="size-5" />
              {t('add')}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
