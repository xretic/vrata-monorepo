// SPDX-License-Identifier: Apache-2.0
'use client';

import { Badge, FailureIcon, SuccessIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { auditActionKey, type AuditEvent } from '../model/actions';

export function AuditAction({ action }: Pick<AuditEvent, 'action'>) {
  const t = useTranslations('audit.actions');
  const key = auditActionKey(action);
  return key === undefined ? <span className="font-mono text-sm">{action}</span> : t(key);
}

export function AuditOutcome({ outcome }: Pick<AuditEvent, 'outcome'>) {
  const t = useTranslations('audit');
  return (
    <Badge
      tone={outcome === 'failure' ? 'rose' : 'green'}
      icon={outcome === 'failure' ? FailureIcon : SuccessIcon}
    >
      {t(outcome)}
    </Badge>
  );
}
