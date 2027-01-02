// SPDX-License-Identifier: Apache-2.0
'use client';

import { Arch, Card, initialsOf } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { AvatarField } from '../../features/change-avatar';
import { OrganizationForm } from '../../features/edit-organization';
import { bffPath } from '../../shared/api/call-bff';
import { may, type OpenRealm } from '../../shared/lib/administrator';
import { pictureHref } from '../../shared/lib/links';
import { Page } from '../../shared/ui/page';
import { Trail } from '../../shared/ui/trail';

export function OrganizationSettingsPage({ realm }: { readonly realm: OpenRealm }) {
	const t = useTranslations();
	const readOnly = !may(realm, 'manage_organization');
	const arch = (
		<Arch size="lg" src={pictureHref(realm.avatar)}>
			{initialsOf(realm.displayName).slice(0, 1)}
		</Arch>
	);
	return (
		<Page width="narrow">
			<Trail realm={realm.slug} section="settings" />
			<h1>{t('nav.settings')}</h1>
			{readOnly && <p className="mt-3">{t('common.readOnly')}</p>}
			<div className="mt-6 flex flex-col gap-5">
				<Card title={t('picture.title')}>
					{readOnly ? (
						arch
					) : (
						<AvatarField
							path={bffPath(realm.slug, 'avatar')}
							hasPicture={realm.avatar !== null}
						>
							{arch}
						</AvatarField>
					)}
				</Card>
				<Card title={t('common.organization')}>
					<OrganizationForm
						key={`${realm.displayName} ${realm.locale} ${String(realm.registrationEnabled)}`}
						realm={realm}
						readOnly={readOnly}
					/>
				</Card>
			</div>
		</Page>
	);
}
