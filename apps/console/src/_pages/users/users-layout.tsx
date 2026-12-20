// SPDX-License-Identifier: Apache-2.0
'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type { UserSummary } from '../../entities/user';
import { sectionHref } from '../../shared/lib/links';
import { SplitView } from '../../shared/ui/split-view';
import { Trail } from '../../shared/ui/trail';
import { UserSearch } from '../../widgets/user-search';

export interface UsersLayoutProps {
  readonly realm: string;
  readonly initial: { readonly items: readonly UserSummary[]; readonly next: string | null };
  readonly children: ReactNode;
}

export function UsersLayout({ realm, initial, children }: UsersLayoutProps) {
  const t = useTranslations();
  return (
    <SplitView
      label={t('nav.users')}
      showLabel={t('users.showList')}
      hideLabel={t('users.hideList')}
      indexHref={sectionHref(realm, 'users')}
      trail={<Trail realm={realm} section="users" />}
      list={<UserSearch realm={realm} initial={initial} />}
    >
      {children}
    </SplitView>
  );
}
