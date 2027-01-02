// SPDX-License-Identifier: Apache-2.0
'use client';

import { Badge, DoneIcon, FailureIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { auditActionKey, type AuditEvent } from '../model/actions';

export function AuditAction({ action }: Pick<AuditEvent, 'action'>) {
	const t = useTranslations('audit.actions');
	const key = auditActionKey(action);
	return key === undefined ? <span className="font-mono text-sm">{action}</span> : t(key);
}

/** A failure stands out; a success is the normal case and stays quiet. */
export function AuditOutcome({ outcome }: Pick<AuditEvent, 'outcome'>) {
	const t = useTranslations('audit');
	if (outcome === 'failure') {
		return (
			<Badge tone="rose" icon={FailureIcon}>
				{t(outcome)}
			</Badge>
		);
	}
	return (
		<span className="inline-flex items-center gap-1.5 py-0.5 text-sm text-muted-foreground">
			<DoneIcon className="size-4 flex-none text-green-strong" />
			{t(outcome)}
		</span>
	);
}
