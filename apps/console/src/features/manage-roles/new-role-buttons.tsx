// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { AddIcon, Button, GroupIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import type { Role } from '../../entities/role';
import { roleChangedResponse } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { RoleFailure } from './role-failure';

export interface NewRoleButtonsProps {
	readonly realm: string;
	readonly roles: readonly Role[];
	/** Opens what was created, to give it a name. */
	readonly onCreated: (roleId: string) => void;
}

/** Creates a role or a group at the bottom, without any permission: everything else is done in place. */
export function NewRoleButtons({ realm, roles, onCreated }: NewRoleButtonsProps) {
	const t = useTranslations('roleEditor');
	const router = useRouter();
	const create = useMutation({
		mutationFn: (kind: Role['kind']) => {
			const base = t(kind === 'group' ? 'newGroup' : 'newRole');
			const taken = new Set(roles.map(({ name }) => name.toLowerCase()));
			let name = base;
			for (let count = 2; taken.has(name.toLowerCase()); count += 1)
				name = `${base} ${String(count)}`;
			return callBff(bffPath(realm, 'roles'), roleChangedResponse, {
				method: 'POST',
				body: { kind, name, color: null, permissions: [] },
			});
		},
		onSuccess: ({ id }) => {
			router.refresh();
			onCreated(id);
		},
	});
	return (
		<div>
			<div className="flex flex-wrap gap-2">
				<Button
					disabled={create.isPending}
					onClick={() => {
						create.mutate('role');
					}}
				>
					<AddIcon className="size-5" />
					{t('newRole')}
				</Button>
				<Button
					variant="outline"
					disabled={create.isPending}
					onClick={() => {
						create.mutate('group');
					}}
				>
					<GroupIcon className="size-5" />
					{t('newGroup')}
				</Button>
			</div>
			<RoleFailure error={create.error} conflict={t('tooMany')} />
		</div>
	);
}
