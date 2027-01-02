// SPDX-License-Identifier: Apache-2.0
'use client';

import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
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
import { auditEventResponse, pageOf } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';
import { Page } from '../../shared/ui/page';
import { Trail } from '../../shared/ui/trail';

const answer = pageOf(auditEventResponse);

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
			return callBff(`${bffPath(realm, 'audit')}?${query.toString()}`, answer);
		},
		initialPageParam: null as string | null,
		getNextPageParam: ({ next }) => next,
		placeholderData: keepPreviousData,
		// The administrator comes here to see what has just happened.
		staleTime: 0,
		...(action === ''
			? {
					initialData: {
						pages: [{ ...initial, items: [...initial.items] }],
						pageParams: [null],
					},
				}
			: {}),
	});
	const events = log.data?.pages.flatMap(({ items }) => items) ?? [];
	const selected = events.find(({ id }) => id === selectedId) ?? events[0];
	return (
		<Page>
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
			<div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
				<div className="flex min-w-0 flex-col gap-6">
					{groupByDay(events).map(({ day, events: dayEvents }) => (
						<section key={day} aria-labelledby={`day-${day}`}>
							<h2 id={`day-${day}`} className="mb-2 text-[15px]/6">
								{format.dateTime(new Date(day), { dateStyle: 'long' })}
							</h2>
							<ul className="divide-y divide-border overflow-clip rounded-xl border border-border shadow-raised">
								{dayEvents.map((event) => (
									<li key={event.id}>
										<button
											type="button"
											aria-current={
												event.id === selected?.id ? 'true' : undefined
											}
											className="grid min-h-11 w-full grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-x-3.5 px-4 py-2.5 text-start transition-colors duration-150 -outline-offset-2 hover:bg-surface motion-reduce:transition-none xl:aria-[current]:bg-muted sm:grid-cols-[max-content_minmax(0,1.3fr)_minmax(0,1fr)_minmax(6.75rem,max-content)]"
											onClick={() => {
												setSelectedId(event.id);
											}}
										>
											<AuditPicture
												action={event.action}
												outcome={event.outcome}
											/>
											<span className="flex min-w-0 flex-col">
												<span className="font-medium wrap-anywhere">
													<AuditAction action={event.action} />
												</span>
												<time
													dateTime={event.occurredAt}
													className="text-sm text-muted-foreground"
												>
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
											<div className="border-t border-border bg-surface px-4 pt-1 pb-5 xl:hidden">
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
						className="sticky top-8 min-w-0 rounded-xl border border-border bg-background p-6 shadow-raised max-xl:hidden"
					>
						<h2 className="mb-2">
							<AuditAction action={selected.action} />
						</h2>
						<AuditOutcome outcome={selected.outcome} />
						<AuditDetails realm={realm} event={selected} />
					</section>
				)}
			</div>
		</Page>
	);
}
