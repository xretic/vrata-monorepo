// SPDX-License-Identifier: Apache-2.0
// How the sign-in pages of a realm look: admin-api writes it, the idp reads it.
import type { RealmBrandingRequest } from '@vrata/contracts/branding';
import type { Realm } from './settings.ts';

export const REALM_NAMES: Readonly<Record<Realm, string>> = {
	default: 'Example Shop',
	system: 'Vrata administration',
};

const none = { logo: null, primaryColor: null };
export const branding = new Map<string, RealmBrandingRequest>([
	['default', { logo: null, primaryColor: '#1f4b8f' }],
	['system', none],
]);

export function lookOf(realm: Realm) {
	const { logo, primaryColor } = branding.get(realm) ?? none;
	return {
		displayName: REALM_NAMES[realm],
		...(logo === null ? {} : { logo }),
		...(primaryColor === null ? {} : { primaryColor }),
	};
}
