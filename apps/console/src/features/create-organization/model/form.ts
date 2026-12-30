// SPDX-License-Identifier: Apache-2.0
import { realmCreateRequest } from '@vrata/contracts/admin';
import type { LOCALES } from '@vrata/contracts/realm-settings';
import type { z } from 'zod';

/** What the form asks; the same rules as in admin-api. Session limits keep their defaults. */
export const newOrganizationSchema = realmCreateRequest.pick({
	displayName: true,
	slug: true,
	locale: true,
	registrationEnabled: true,
});
export type NewOrganization = z.output<typeof newOrganizationSchema>;
export type NewOrganizationInput = z.input<typeof newOrganizationSchema>;

/** Languages of the e-mails, in their own words. */
export const MAIL_LANGUAGES: Readonly<Record<(typeof LOCALES)[number], string>> = {
	en: 'English',
	cs: 'Čeština',
	uk: 'Українська',
	ru: 'Русский',
};

/** A short name to start from: "Acme Shop, s.r.o." is `acme-shop-s-r-o`. Empty when no letter fits. */
export function suggestSlug(name: string): string {
	return name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.slice(0, 32)
		.replace(/^-+|-+$/g, '');
}
