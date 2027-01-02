// SPDX-License-Identifier: Apache-2.0
'use client';

import { FieldError } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { bffErrorCode } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

export interface RoleFailureProps {
	readonly error: unknown;
	/** What a conflict means here. */
	readonly conflict: string;
}

export function RoleFailure({ error, conflict }: RoleFailureProps) {
	const t = useTranslations('roleEditor');
	if (error === null || error === undefined) return null;
	const code = bffErrorCode(error);
	if (code === 'conflict') return <FieldError>{conflict}</FieldError>;
	if (code === 'forbidden') return <FieldError>{t('notAllowed')}</FieldError>;
	return <Failure error={error} />;
}
