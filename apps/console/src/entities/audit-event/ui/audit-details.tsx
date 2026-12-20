// SPDX-License-Identifier: Apache-2.0
'use client';

import { ApplicationsIcon, buttonClasses, ProfileIcon } from '@vrata/ui';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'use-intl';
import { applicationHref, userHref } from '../../../shared/lib/links';
import type { AuditEvent } from '../model/actions';

export interface AuditDetailsProps {
  readonly realm: string;
  readonly event: AuditEvent;
}

function hasDetails(details: unknown): details is object {
  return typeof details === 'object' && details !== null && Object.keys(details).length > 0;
}

/** Everything the log knows about one event. It holds IDs, not e-mail addresses. */
export function AuditDetails({ realm, event }: AuditDetailsProps) {
  const t = useTranslations('audit');
  const format = useFormatter();
  const facts = [
    [t('actor'), event.actorId ?? event.actorType],
    [t('target'), event.targetId],
    [t('ip'), event.ip],
    [t('action'), event.action],
    [t('request'), event.requestId],
    [t('details'), hasDetails(event.details) ? JSON.stringify(event.details, null, 1) : null],
  ] as const;
  const { targetId, targetType } = event;
  const link = buttonClasses({ variant: 'outline', className: 'mt-6' });
  return (
    <>
      {event.action === 'token.reuse_detected' && <p className="mt-2.5">{t('info.reuse')}</p>}
      {event.action === 'client.secret_rotated' && <p className="mt-2.5">{t('info.secret')}</p>}
      <dl className="mt-5 grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-5 gap-y-2.5">
        <dt className="text-muted-foreground">{t('time')}</dt>
        <dd>
          <time dateTime={event.occurredAt}>
            {format.dateTime(new Date(event.occurredAt), {
              dateStyle: 'long',
              timeStyle: 'medium',
            })}
          </time>
        </dd>
        {facts.map(
          ([label, value]) =>
            value !== null && (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-mono text-sm wrap-anywhere">{value}</dd>
              </div>
            ),
        )}
      </dl>
      {targetId !== null && targetType === 'user' && (
        <Link href={userHref(realm, targetId)} className={link}>
          <ProfileIcon className="size-[18px]" />
          {t('openUser')}
        </Link>
      )}
      {targetId !== null && targetType === 'client' && (
        <Link href={applicationHref(realm, targetId)} className={link}>
          <ApplicationsIcon className="size-[18px]" />
          {t('openApplication')}
        </Link>
      )}
    </>
  );
}
