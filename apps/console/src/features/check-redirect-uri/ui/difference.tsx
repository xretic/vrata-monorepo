// SPDX-License-Identifier: Apache-2.0
'use client';

import { useTranslations } from 'use-intl';
import { firstCharacter, type UriDifference } from '../model/compare';

export interface DifferenceProps {
  readonly difference: UriDifference;
}

export function Difference({ difference }: DifferenceProps) {
  const t = useTranslations('check');
  const { reason, common, sentRest, savedRest, position } = difference;
  const explain = () => {
    switch (reason) {
      case 'extraSlash':
        return t('extraSlash');
      case 'extraTail':
        return t('extraTail', { text: sentRest });
      case 'missingTail':
        return t('missingTail', { text: savedRest });
      case 'letterCase':
      case 'character':
        return t(reason, {
          position,
          sent: firstCharacter(sentRest),
          saved: firstCharacter(savedRest),
        });
    }
  };
  return (
    <>
      <p className="mb-4 text-2xl font-semibold wrap-anywhere">{explain()}</p>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-5 gap-y-1.5 [&_dd]:font-mono [&_dd]:text-sm [&_dd]:wrap-anywhere">
        <dt className="text-muted-foreground">{t('sent')}</dt>
        <dd>
          <Address common={common} rest={sentRest} />
        </dd>
        <dt className="text-muted-foreground">{t('saved')}</dt>
        <dd>
          <Address common={common} rest={savedRest} />
        </dd>
      </dl>
    </>
  );
}

/** The address with the first different character marked, or a gap where one is missing. */
function Address({ common, rest }: { readonly common: string; readonly rest: string }) {
  const first = firstCharacter(rest);
  return (
    <>
      {common}
      {first === '' ? (
        <span className="inline-block h-5 w-2.5 border-b-2 border-destructive align-text-bottom" />
      ) : (
        <mark className="rounded-sm bg-destructive px-0.5 font-medium text-background">
          {first}
        </mark>
      )}
      {rest.slice(first.length)}
    </>
  );
}
