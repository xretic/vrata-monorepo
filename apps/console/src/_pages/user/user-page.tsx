// SPDX-License-Identifier: Apache-2.0
'use client';

import { Avatar } from '@vrata/ui';
import { useId } from 'react';
import { useTranslations } from 'use-intl';
import { AuditTable, type AuditEvent } from '../../entities/audit-event';
import { UserFacts, type UserDetails } from '../../entities/user';
import { UserAccess } from '../../features/change-user-access';
import { Trail } from '../../shared/ui/trail';

export interface UserPageProps {
  readonly realm: string;
  readonly user: UserDetails;
  readonly events: readonly AuditEvent[];
  readonly canWrite: boolean;
}

export function UserPage({ realm, user, events, canWrite }: UserPageProps) {
  const t = useTranslations('user');
  const common = useTranslations('common');
  const eventsId = useId();
  return (
    <>
      <Trail realm={realm} section="users" page={user.displayName ?? user.email} />
      <div className="flex items-center gap-4">
        <Avatar id={user.id} name={user.displayName ?? user.email} size="lg" />
        <div className="min-w-0">
          <h1>{user.displayName ?? common('noName')}</h1>
          <p className="mt-1 wrap-anywhere text-muted-foreground">
            {t(user.emailVerified ? 'verified' : 'unverified', { email: user.email })}
          </p>
        </div>
      </div>
      {!canWrite && <p className="mt-3">{common('readOnly')}</p>}
      <div className="mt-9 grid items-start gap-12 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)] xl:gap-16">
        <div className="flex min-w-0 flex-col gap-12">
          <UserAccess key={user.id} realm={realm} user={user} readOnly={!canWrite} />
          <section aria-labelledby={eventsId}>
            <h2 id={eventsId} className="mb-3">
              {t('events')}
            </h2>
            <AuditTable events={events} />
          </section>
        </div>
        <UserFacts user={user} />
      </div>
    </>
  );
}
