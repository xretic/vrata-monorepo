// SPDX-License-Identifier: Apache-2.0
'use client';

import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { auditEventResponse, pageOf } from '@vrata/contracts/admin';
import { Button, NativeSelect } from '@vrata/ui';
import { useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';
import {
  AUDIT_ACTIONS,
  AuditAction,
  AuditDetails,
  AuditOutcome,
  AuditPicture,
  groupByDay,
  type AuditEvent,
} from '../../entities/audit-event';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';
import { Trail } from '../../shared/ui/trail';

const page = pageOf(auditEventResponse);

export interface AuditPageProps {
  readonly realm: string;
  /** The newest events, from the server. */
  readonly initial: { readonly items: readonly AuditEvent[]; readonly next: string | null };
}

export function AuditPage({ realm, initial }: AuditPageProps) {
  const t = useTranslations('audit');
  const common = useTranslations('common');
  const format = useFormatter();
  const [action, setAction] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const log = useInfiniteQuery({
    queryKey: ['audit', realm, action],
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({
        ...(action === '' ? {} : { action }),
        ...(pageParam === null ? {} : { before: pageParam }),
      });
      return callBff(`${bffPath(realm, 'audit')}?${query.toString()}`, page);
    },
    initialPageParam: null as string | null,
    getNextPageParam: ({ next }) => next,
    placeholderData: keepPreviousData,
    // The administrator comes here to see what has just happened.
    staleTime: 0,
    ...(action === ''
      ? { initialData: { pages: [{ ...initial, items: [...initial.items] }], pageParams: [null] } }
      : {}),
  });
  const events = log.data?.pages.flatMap(({ items }) => items) ?? [];
  const selected = events.find(({ id }) => id === selectedId) ?? events[0];
  return (
    <main className="mx-auto max-w-[1320px] px-5 py-8 lg:px-12 lg:py-10">
      <Trail realm={realm} section="audit" />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="flex-1 basis-48">{t('title')}</h1>
        <NativeSelect
          bordered
          aria-label={t('filter')}
          value={action}
          onChange={(event) => {
            setAction(event.target.value);
          }}
        >
          <option value="">{t('all')}</option>
          {AUDIT_ACTIONS.map(([value, key]) => (
            <option key={value} value={value}>
              {t(`actions.${key}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <p role="status" className="mt-1 text-muted-foreground">
        {events.length === 0 ? t('none') : t('shown', { count: events.length })}
      </p>
      <Failure error={log.error} />
      <div className="mt-7 grid items-start gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-16">
        <div className="flex min-w-0 flex-col gap-9">
          {groupByDay(events).map(({ day, events: dayEvents }) => (
            <section key={day} aria-labelledby={`day-${day}`}>
              <h2 id={`day-${day}`} className="mb-1.5">
                {format.dateTime(new Date(day), { dateStyle: 'long' })}
              </h2>
              <ul className="-mx-3 flex flex-col gap-0.5">
                {dayEvents.map((event) => (
                  <li key={event.id}>
                    <button
                      type="button"
                      aria-current={event.id === selected?.id ? 'true' : undefined}
                      className="grid min-h-11 w-full grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-x-3.5 rounded-ui px-3 py-2.5 text-left hover:bg-muted aria-[current]:bg-muted sm:grid-cols-[max-content_minmax(0,1.3fr)_minmax(0,1fr)_minmax(6.75rem,max-content)]"
                      onClick={() => {
                        setSelectedId(event.id);
                      }}
                    >
                      <AuditPicture action={event.action} outcome={event.outcome} />
                      <span className="flex min-w-0 flex-col">
                        <span className="font-medium wrap-anywhere">
                          <AuditAction action={event.action} />
                        </span>
                        <time dateTime={event.occurredAt} className="text-sm text-muted-foreground">
                          {format.dateTime(new Date(event.occurredAt), {
                            hour: '2-digit',
                            minute: '2-digit',
                            hourCycle: 'h23',
                          })}
                        </time>
                      </span>
                      <span className="truncate font-mono text-sm text-muted-foreground max-sm:hidden">
                        {event.targetId}
                      </span>
                      <AuditOutcome outcome={event.outcome} />
                    </button>
                    {/* Below the row on a phone, where a column beside the list does not fit. */}
                    {event.id === selected?.id && (
                      <div className="px-3 pb-6 lg:hidden">
                        <AuditDetails realm={realm} event={event} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {log.hasNextPage && (
            <div>
              <Button
                variant="outline"
                disabled={log.isFetchingNextPage}
                onClick={() => void log.fetchNextPage()}
              >
                {common('more')}
              </Button>
            </div>
          )}
        </div>
        {selected !== undefined && (
          <section
            aria-live="polite"
            aria-label={t('selected')}
            className="sticky top-8 min-w-0 rounded-xl border border-border bg-surface p-6 max-lg:hidden"
          >
            <h2 className="mb-2">
              <AuditAction action={selected.action} />
            </h2>
            <AuditOutcome outcome={selected.outcome} />
            <AuditDetails realm={realm} event={selected} />
          </section>
        )}
      </div>
    </main>
  );
}
