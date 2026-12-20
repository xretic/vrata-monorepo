// SPDX-License-Identifier: Apache-2.0
'use client';

import { AddIcon, Button, FieldError, Input, RemoveIcon } from '@vrata/ui';
import { useId } from 'react';
import { useTranslations } from 'use-intl';
import { useDraft } from '../model/draft-context';
import { draftProblems } from '../model/problems';

const MAX_URIS = 20;

export interface UriListProps {
  readonly readOnly: boolean;
}

export function UriList({ readOnly }: UriListProps) {
  const t = useTranslations('application');
  const problem = useTranslations('uriProblem');
  const id = useId();
  const draft = useDraft((state) => state);
  const problems = draftProblems(draft);
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{t('urisTitle')}</h2>
      <p className="mt-1 mb-4 text-muted-foreground">{t('urisText')}</p>
      <ul className="flex flex-col gap-2.5">
        {draft.uris.map(({ key, value }, index) => {
          const reason = problems.uris.get(key);
          const errorId = `${id}-${String(key)}`;
          return (
            <li key={key}>
              <div className="flex flex-wrap gap-x-4">
                <Input
                  mono
                  type="url"
                  autoComplete="off"
                  aria-label={t('uri', { number: index + 1 })}
                  aria-invalid={reason === undefined ? undefined : true}
                  aria-describedby={reason === undefined ? undefined : errorId}
                  value={value}
                  readOnly={readOnly}
                  className="flex-1 basis-60"
                  onChange={(event) => {
                    draft.setUri(key, event.target.value);
                  }}
                />
                {!readOnly && (
                  <Button
                    variant="link"
                    className="mr-0 sm:ml-0"
                    aria-label={t('removeUri', { uri: value })}
                    onClick={() => {
                      draft.removeUri(key);
                    }}
                  >
                    <RemoveIcon className="size-[18px]" />
                    {t('remove')}
                  </Button>
                )}
              </div>
              {reason !== undefined && <FieldError id={errorId}>{problem(reason)}</FieldError>}
            </li>
          );
        })}
      </ul>
      {problems.noUris && <FieldError>{t('uriNeeded')}</FieldError>}
      {!readOnly && draft.uris.length < MAX_URIS && (
        <Button
          variant="link"
          className="mt-2"
          onClick={() => {
            draft.addUri('https://');
          }}
        >
          <AddIcon className="size-5" />
          {t('addUri')}
        </Button>
      )}
    </section>
  );
}
