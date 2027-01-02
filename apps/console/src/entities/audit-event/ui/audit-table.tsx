// SPDX-License-Identifier: Apache-2.0
'use client';

import { useFormatter, useTranslations } from 'use-intl';
import type { AuditEvent } from '../model/actions';
import { AuditAction, AuditOutcome } from './audit-action';

export interface AuditTableProps {
	readonly events: readonly AuditEvent[];
}

/** The last events of one user. */
export function AuditTable({ events }: AuditTableProps) {
	const t = useTranslations('user');
	const format = useFormatter();
	if (events.length === 0)
		return <p className="px-5 py-5 text-muted-foreground sm:px-6">{t('noEvents')}</p>;
	return (
		<table className="w-full table-fixed [&_:is(td,th)]:px-2 [&_:is(td,th)]:py-3 [&_:is(td,th):first-child]:ps-5 [&_:is(td,th):last-child]:pe-5 [&_th]:text-start [&_th]:font-medium sm:[&_:is(td,th):first-child]:ps-6 sm:[&_:is(td,th):last-child]:pe-6">
			<thead className="bg-surface text-sm text-muted-foreground [&_th]:py-2!">
				<tr>
					<th scope="col">{t('time')}, UTC</th>
					<th scope="col">{t('event')}</th>
					<th scope="col" className="max-sm:hidden">
						IP
					</th>
					<th scope="col">{t('result')}</th>
				</tr>
			</thead>
			<tbody className="[&_tr]:border-t [&_tr]:border-border [&_tr]:align-middle">
				{events.map((event) => (
					<tr key={event.id}>
						<td className="text-muted-foreground">
							<time dateTime={event.occurredAt}>
								{format.dateTime(new Date(event.occurredAt), {
									day: 'numeric',
									month: 'short',
									hour: '2-digit',
									minute: '2-digit',
									hourCycle: 'h23',
								})}
							</time>
						</td>
						<th scope="row" className="wrap-anywhere">
							<AuditAction action={event.action} />
						</th>
						<td className="font-mono text-sm wrap-anywhere text-muted-foreground max-sm:hidden">
							{event.ip}
						</td>
						<td>
							<AuditOutcome outcome={event.outcome} />
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}
