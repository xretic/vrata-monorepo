// SPDX-License-Identifier: Apache-2.0
'use client';

import { FieldError } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { bffErrorCode } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

/** The only conflict about a member: nobody would be left to manage the organization. */
export function MemberFailure({ error }: { readonly error: unknown }) {
	const t = useTranslations('members');
	if (error !== null && bffErrorCode(error) === 'conflict')
		return <FieldError>{t('lastOwner')}</FieldError>;
	return <Failure error={error} />;
}
