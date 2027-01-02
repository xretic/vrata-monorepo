// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import type { RoleLabel } from '@vrata/contracts/admin';
import { Button, EditIcon, FieldError } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { RoleBadges, RoleChecks, type Role } from '../../entities/role';
import { memberChangedResponse } from '../../shared/api/answers';
import { bffErrorCode, callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

export interface AssignRolesProps {
	/** Where the new list goes: a member, or the roles of a user. */
	readonly path: string;
	/** Who it is, for screen readers. */
	readonly email: string;
	readonly roles: readonly Role[];
	readonly held: readonly RoleLabel[];
	readonly canChange: boolean;
	/** People of the team; the users of a site are never its owner. */
	readonly withOwner?: boolean | undefined;
}

/** The roles that somebody has, and a list to change them. */
export function AssignRoles({
	path,
	email,
	roles,
	held,
	canChange,
	withOwner = false,
}: AssignRolesProps) {
	const t = useTranslations('roleEditor');
	const members = useTranslations('members');
	const common = useTranslations('common');
	const router = useRouter();
	const [chosen, setChosen] = useState<readonly string[]>();
	const save = useMutation({
		mutationFn: (next: readonly string[]) =>
			callBff(path, memberChangedResponse, { method: 'PUT', body: { roles: next } }),
		onSuccess: () => {
			setChosen(undefined);
			router.refresh();
		},
	});
	if (chosen === undefined)
		return (
			<div className="flex min-w-0 flex-wrap items-center gap-2">
				<RoleBadges roles={held} />
				{canChange && (
					<Button
						variant="link"
						className="mx-0"
						aria-label={t('changeOf', { email })}
						onClick={() => {
							save.reset();
							setChosen(held.map(({ id }) => id));
						}}
					>
						<EditIcon className="size-[18px]" />
						{t('change')}
					</Button>
				)}
			</div>
		);
	return (
		<div className="w-full rounded-ui border border-border bg-surface px-4 py-3">
			<RoleChecks
				label={t('of', { email })}
				roles={roles}
				value={chosen}
				withOwner={withOwner}
				onChange={setChosen}
			/>
			{save.error !== null && bffErrorCode(save.error) === 'conflict' ? (
				<FieldError>{members('lastOwner')}</FieldError>
			) : (
				<Failure error={save.error} />
			)}
			<div className="mt-3 flex flex-wrap gap-2">
				<Button
					disabled={save.isPending}
					onClick={() => {
						save.mutate(chosen);
					}}
				>
					{common('save')}
				</Button>
				<Button
					variant="outline"
					onClick={() => {
						setChosen(undefined);
					}}
				>
					{common('cancel')}
				</Button>
			</div>
		</div>
	);
}
