// SPDX-License-Identifier: Apache-2.0
'use client';

import { Avatar, LocaleSwitcher, type Locale, type Theme } from '@vrata/ui';
import { useId, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';
import { ChooseTheme } from '../../features/choose-theme';
import { SignOutButton } from '../../features/sign-out';
import { RoleName } from '../../entities/member';
import type { OpenRealm, SignedInAdministrator } from '../../shared/lib/administrator';
import { Facts } from '../../shared/ui/facts';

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
	const memberships = realms.flatMap(({ slug, displayName, role: own }) =>
		own === null
			? []
			: // Names are not unique; the slug is.
				[[`${displayName} (${slug})`, <RoleName key="role" role={own} />] as const],
	);
	const date = (value: string) =>
		`${format.dateTime(new Date(value), { dateStyle: 'long', timeStyle: 'short' })} UTC`;
	return (
		<main className="mx-auto max-w-3xl px-5 py-8 lg:py-12">
			<h1>{t('common.settings')}</h1>
			<div className="mt-9 flex flex-col gap-12">
				{profile !== null && (
					<Part title={t('settings.profile')}>
						<div className="mb-5 flex items-center gap-4">
							<Avatar name={profile.name ?? profile.email} size="lg" tone="primary" />
							<div className="min-w-0">
								<p className="font-medium">{profile.name ?? t('common.noName')}</p>
								<p className="wrap-anywhere text-muted-foreground">
									{profile.email}
								</p>
							</div>
						</div>
						<Facts
							facts={[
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
					</Part>
				)}
				{role !== null && (
					<Part title={t('settings.role')}>
						<p className="font-medium">{t(`roles.${role}.name`)}</p>
						<p className="mt-1 text-muted-foreground">{t(`roles.${role}.text`)}</p>
					</Part>
				)}
				{memberships.length > 0 && (
					<Part title={t('organizations.title')}>
						<Facts facts={memberships} />
					</Part>
				)}
				<Part title={t('settings.interface')}>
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
				</Part>
				<Part title={t('settings.session')}>
					<p className="mb-4 text-muted-foreground">{t('settings.sessionText')}</p>
					<SignOutButton />
				</Part>
			</div>
		</main>
	);
}

function Part({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	const id = useId();
	return (
		<section aria-labelledby={id}>
			<h2 id={id} className="mb-4">
				{title}
			</h2>
			{children}
		</section>
	);
}
