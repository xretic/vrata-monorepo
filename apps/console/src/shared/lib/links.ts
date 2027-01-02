// SPDX-License-Identifier: Apache-2.0
// Addresses of the console's pages.

/** Of the person who is signed in, not of an organization. */
export const SETTINGS_HREF = '/settings';

/** Where a person sees their organizations and invitations. */
export const ORGANIZATIONS_HREF = '/organizations';
export const NEW_ORGANIZATION_HREF = `${ORGANIZATIONS_HREF}/new`;

export type Section = 'applications' | 'users' | 'members' | 'roles' | 'audit' | 'settings';

export function sectionHref(realm: string, section: Section): string {
	return `/realms/${encodeURIComponent(realm)}/${section}`;
}

export function applicationHref(realm: string, clientId: string): string {
	return `${sectionHref(realm, 'applications')}/${encodeURIComponent(clientId)}`;
}

/** Not under /applications: "new" is a valid client ID. */
export function newApplicationHref(realm: string): string {
	return `/realms/${encodeURIComponent(realm)}/new-application`;
}

export function userHref(realm: string, userId: string): string {
	return `${sectionHref(realm, 'users')}/${encodeURIComponent(userId)}`;
}

/** A picture from the storage, by the `avatar` of whoever it shows (ADR-0025). */
export function pictureHref(avatar: string | null | undefined): string | undefined {
	return typeof avatar === 'string'
		? `/api/avatars/${avatar.split('/').map(encodeURIComponent).join('/')}`
		: undefined;
}
