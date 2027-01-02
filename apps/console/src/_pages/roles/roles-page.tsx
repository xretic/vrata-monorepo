// SPDX-License-Identifier: Apache-2.0
'use client';

import { Card } from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import type { Role } from '../../entities/role';
import { NewRoleButtons, RoleForm, RoleTree } from '../../features/manage-roles';
import { may, type OpenRealm } from '../../shared/lib/administrator';
import { Page } from '../../shared/ui/page';
import { Trail } from '../../shared/ui/trail';

export interface RolesPageProps {
	readonly realm: OpenRealm;
	/** From the strongest. */
	readonly roles: readonly Role[];
}

export function RolesPage({ realm, roles }: RolesPageProps) {
	const t = useTranslations('roleEditor');
	const [selectedId, setSelectedId] = useState<string>();
	const canManage = may(realm, 'manage_roles');
	const selected = roles.find(({ id }) => id === selectedId) ?? roles[0];
	return (
		<Page>
			<Trail realm={realm.slug} section="roles" />
			<div className="flex flex-wrap items-start gap-x-6 gap-y-4">
				<div className="min-w-0 flex-1 basis-72">
					<h1>{t('title')}</h1>
					<p className="mt-1 max-w-[65ch] text-muted-foreground">{t('text')}</p>
				</div>
				{canManage && (
					<NewRoleButtons realm={realm.slug} roles={roles} onCreated={setSelectedId} />
				)}
			</div>
			<div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
				<Card title={t('order')}>
					<RoleTree
						realm={realm.slug}
						roles={roles}
						selectedId={selected?.id}
						onSelect={setSelectedId}
						canManage={canManage}
					/>
				</Card>
				{selected !== undefined && (
					<Card title={selected.name} className="xl:sticky xl:top-8">
						<RoleForm
							key={selected.id}
							realm={realm.slug}
							roles={roles}
							role={selected}
							canManage={canManage}
							givable={realm.rolePermissions}
							onDeleted={() => {
								setSelectedId(undefined);
							}}
						/>
					</Card>
				)}
			</div>
		</Page>
	);
}
