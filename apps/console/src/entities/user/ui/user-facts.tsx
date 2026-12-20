// SPDX-License-Identifier: Apache-2.0
'use client';

import type { userDetailsResponse } from '@vrata/contracts/admin';
import {
  CalendarIcon,
  ClockIcon,
  IconTile,
  IdIcon,
  PasswordIcon,
  SecureIcon,
  type Icon,
  type Tone,
} from '@vrata/ui';
import type { ReactNode } from 'react';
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
    [
      ClockIcon,
      'blue',
      t('lastLogin'),
      user.lastLoginAt === null ? common('never') : `${date(user.lastLoginAt)} UTC`,
    ],
    [
      SecureIcon,
      user.mfa ? 'green' : 'amber',
      t('secondFactor'),
      user.mfa ? t('mfaOn') : t('mfaOff'),
    ],
    [PasswordIcon, 'violet', t('password'), user.hasPassword ? t('passwordOn') : t('passwordOff')],
    [CalendarIcon, 'neutral', t('created'), `${date(user.createdAt)} UTC`],
  ] as const;
  return (
    <dl className="flex min-w-0 flex-col gap-4.5">
      {facts.map(([icon, tone, label, value]) => (
        <Fact key={label} icon={icon} tone={tone} label={label}>
          {value}
        </Fact>
      ))}
      <Fact icon={IdIcon} tone="neutral" label={t('id')}>
        <span className="font-mono text-sm wrap-anywhere">{user.id}</span>
      </Fact>
    </dl>
  );
}

interface FactProps {
  readonly icon: Icon;
  readonly tone: Tone;
  readonly label: string;
  readonly children: ReactNode;
}

function Fact({ icon, tone, label, children }: FactProps) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5">
      <dt className="contents">
        <span className="row-span-2">
          <IconTile icon={icon} tone={tone} />
        </span>
        <span className="text-sm text-muted-foreground">{label}</span>
      </dt>
      <dd className="col-start-2">{children}</dd>
    </div>
  );
}
