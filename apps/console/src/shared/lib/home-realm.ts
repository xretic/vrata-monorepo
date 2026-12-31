// SPDX-License-Identifier: Apache-2.0

/**
 * The realm the console opens with: the first organization, or the realm of the administrators while
 * there is no other. No name is certain to exist: only the development seed creates `default`.
 */
export function homeRealm(realms: readonly { readonly slug: string }[]): string {
	return realms.find(({ slug }) => slug !== 'system')?.slug ?? 'system';
}
