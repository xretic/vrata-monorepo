// SPDX-License-Identifier: Apache-2.0
'use client';

import type { userDetailsResponse } from '@vrata/contracts/admin';
import { useFormatter, useTranslations } from 'use-intl';
import type { z } from 'zod';

export type UserDetails = z.infer<typeof userDetailsResponse>;

export interface UserFactsProps {
  readonly user: UserDetails;
}

export function UserFacts({ user }: UserFactsProps) {
  const t = useTranslations('user');
  const common = useTranslations('common');
  const format = useFormatter();
  const date = (value: string) =>
    format.dateTime(new Date(value), { dateStyle: 'long', timeStyle: 'short' });
  const facts = [
    [t('lastLogin'), user.lastLoginAt === null ? common('never') : `${date(user.lastLoginAt)} UTC`],
    [t('secondFactor'), user.mfa ? t('mfaOn') : t('mfaOff')],
    [t('password'), user.hasPassword ? t('passwordOn') : t('passwordOff')],
    [t('created'), `${date(user.createdAt)} UTC`],
  ] as const;
  return (
    <dl className="flex min-w-0 flex-col gap-4.5">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
      <div>
        <dt className="text-sm text-muted-foreground">{t('id')}</dt>
        <dd className="font-mono text-sm wrap-anywhere">{user.id}</dd>
      </div>
    </dl>
  );
}
