// SPDX-License-Identifier: Apache-2.0
'use client';

import type { userResponse } from '@vrata/contracts/admin';
import { Avatar, Badge, DisableIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import type { z } from 'zod';
import { userHref } from '../../../shared/lib/links';
import { ListLink } from '../../../shared/ui/list-link';

export type UserSummary = z.infer<typeof userResponse>;

export interface UserRowProps {
  readonly realm: string;
  readonly user: UserSummary;
}

export function UserRow({ realm, user }: UserRowProps) {
  const t = useTranslations();
  return (
    <ListLink
      href={userHref(realm, user.id)}
      picture={<Avatar id={user.id} name={user.displayName ?? user.email} />}
    >
      <span>{user.displayName ?? t('common.noName')}</span>
      <span className="text-sm font-normal text-muted-foreground">{user.email}</span>
      {user.status === 'disabled' && (
        <span className="mt-1">
          <Badge tone="rose" icon={DisableIcon}>
            {t('users.disabled')}
          </Badge>
        </span>
      )}
    </ListLink>
  );
}
