// SPDX-License-Identifier: Apache-2.0
'use client';

import { Avatar, Card, LocaleSwitcher, type Locale, type Theme } from '@vrata/ui';
import { useFormatter, useTranslations } from 'use-intl';
import { ChooseTheme } from '../../features/choose-theme';
import { SignOutButton } from '../../features/sign-out';
import { RoleBadges } from '../../entities/role';
import { AvatarField } from '../../features/change-avatar';
import { OwnNameForm } from '../../features/edit-own-name';
import type { OpenRealm, SignedInAdministrator } from '../../shared/lib/administrator';
import { pictureHref } from '../../shared/lib/links';
import { Facts } from '../../shared/ui/facts';
import { Page } from '../../shared/ui/page';

export interface SettingsPageProps {
	readonly administrator: SignedInAdministrator;
	readonly realms: readonly OpenRealm[];
	readonly locale: Locale;
	readonly theme: Theme;
}

/** The person who is signed in: what the console knows about them and how it looks for them. */
export function SettingsPage({
	administrator: { role, profile },
	realms,
	locale,
	theme,
}: SettingsPageProps) {
	const t = useTranslations();
	const format = useFormatter();
	const memberships = realms.flatMap(({ slug, displayName, roles: own }) =>
		own === null
			? []
			: // Names are not unique; the slug is.
				[[`${displayName} (${slug})`, <RoleBadges key="roles" roles={own} />] as const],
	);
	const date = (value: string) =>
		`${format.dateTime(new Date(value), { dateStyle: 'long', timeStyle: 'short' })} UTC`;
	return (
		<Page width="narrow">
			<h1>{t('common.settings')}</h1>
			<div className="mt-6 flex flex-col gap-5">
				{profile !== null && (
					<Card title={t('settings.profile')}>
						<div className="mb-6 flex flex-col gap-6">
							<AvatarField path="/api/me/avatar" hasPicture={profile.avatar !== null}>
								<Avatar
									name={profile.name ?? profile.email}
									src={pictureHref(profile.avatar)}
									size="lg"
									tone="primary"
								/>
							</AvatarField>
							<OwnNameForm key={profile.name} name={profile.name} />
						</div>
						<Facts
							facts={[
								[t('common.email'), profile.email],
								[
									t('user.secondFactor'),
									profile.mfa ? t('user.mfaOn') : t('user.mfaOff'),
								],
								[
									t('user.lastLogin'),
									profile.lastLoginAt === null
										? t('common.never')
										: date(profile.lastLoginAt),
								],
								[t('user.created'), date(profile.createdAt)],
							]}
						/>
					</Card>
				)}
				{role !== null && (
					<Card title={t('settings.role')}>
						<p className="font-medium">{t(`roles.${role}.name`)}</p>
						<p className="mt-1 text-muted-foreground">{t(`roles.${role}.text`)}</p>
					</Card>
				)}
				{memberships.length > 0 && (
					<Card title={t('organizations.title')}>
						<Facts facts={memberships} />
					</Card>
				)}
				<Card title={t('settings.interface')}>
					<div className="flex flex-col gap-5">
						<div>
							<p className="mb-2 text-sm font-medium">{t('common.theme')}</p>
							<ChooseTheme named current={theme} />
						</div>
						<div className="flex flex-col">
							<p className="mb-2 text-sm font-medium">{t('common.language')}</p>
							<LocaleSwitcher
								bordered
								current={locale}
								label={t('common.language')}
							/>
						</div>
					</div>
				</Card>
				<Card title={t('settings.session')}>
					<p className="mb-4 text-muted-foreground">{t('settings.sessionText')}</p>
					<SignOutButton />
				</Card>
			</div>
		</Page>
	);
}
