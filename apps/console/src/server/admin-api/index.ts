// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { dropSession, getAccess, redirectToSignIn } from '../auth';
import { getConfig, isDemo } from '../config';
import { AdminApiError, type AdminApi, type Administrator, type Realm } from './admin-api';
import { ROLE_PERMISSIONS } from '@vrata/contracts/admin';
import type { OpenRealm, Right, SignedInAdministrator } from '../../shared/lib/administrator';
import { httpAdminApi } from './http';

export type { AdminApi } from './admin-api';

const RIGHTS: readonly Right[] = [...ROLE_PERMISSIONS, 'manage_admins'];

/** The management API on behalf of the signed-in administrator. Throws if nobody is. */
export async function getAdminApi(): Promise<AdminApi> {
	if (process.env.NODE_ENV === 'development' && isDemo()) {
		const { demoAdminApi } = await import('./demo');
		return demoAdminApi();
	}
	const access = await getAccess();
	if (access.state !== 'active') {
		throw new AdminApiError(access.state === 'signed-out' ? 'signed_out' : 'unavailable');
	}
	return httpAdminApi({
		baseUrl: getConfig().adminApiUrl,
		accessToken: access.accessToken,
		onUnauthorized: () => dropSession(access.id),
	});
}

export interface PageContext {
	readonly api: AdminApi;
	readonly me: Administrator;
}

/**
 * For every page and layout that reads data: sends visitors without a session to sign in and
 * people whose account may not use the console to a page that says so. Layouts are not rendered again on navigation, so
 * pages must call this themselves.
 */
export const openPage = cache(async (): Promise<PageContext> => {
	if (!isDemo() && (await getAccess()).state === 'signed-out') await redirectToSignIn();
	const api = await getAdminApi();
	try {
		return { api, me: await api.me() };
	} catch (error) {
		if (error instanceof AdminApiError) {
			if (error.code === 'forbidden') redirect('/auth/no-access');
			// The token is new and still refused. Signing in again would loop.
			if (error.code === 'signed_out') redirect('/auth/failed');
		}
		throw error;
	}
});

const LOOKING: readonly string[] = ['view_users', 'view_audit'];

const describeRealm = ({ permissions, ...realm }: Realm, me: Administrator): OpenRealm => ({
	slug: realm.slug,
	displayName: realm.displayName,
	avatar: realm.avatar,
	roles: realm.roles,
	locale: realm.locale,
	registrationEnabled: realm.registrationEnabled,
	rights: RIGHTS.filter(
		(right) => permissions.includes(right) && (LOOKING.includes(right) || me.mfa),
	),
	rolePermissions: realm.rolePermissions,
});

/** One page of the organizations that the person may open; the first one is for the switcher too. */
export const listOpenRealms = cache(
	async (
		after?: string,
	): Promise<{ readonly items: readonly OpenRealm[]; readonly next: string | null }> => {
		const { api, me } = await openPage();
		const { items, next } = await api.listRealms(after);
		return { items: items.map((realm) => describeRealm(realm, me)), next };
	},
);

/** For pages inside an organization. One that the person has nothing to do with does not exist. */
export const openRealm = cache(
	async (slug: string): Promise<PageContext & { readonly realm: OpenRealm }> => {
		const context = await openPage();
		const realm = await orNotFound(context.api.getRealm(slug));
		return { ...context, realm: describeRealm(realm, context.me) };
	},
);

/** Who is signed in, for the menu and the settings. */
export function describeAdministrator({ role, account }: Administrator): SignedInAdministrator {
	if (account === null) return { role, profile: null };
	const { displayName: name, avatar, email, mfa, lastLoginAt, createdAt } = account;
	return { role, profile: { name, avatar, email, mfa, lastLoginAt, createdAt } };
}

/** For pages: an object that does not exist is a 404 page, anything else an error page. */
export async function orNotFound<T>(result: Promise<T>): Promise<T> {
	try {
		return await result;
	} catch (error) {
		if (error instanceof AdminApiError && error.code === 'not_found') notFound();
		throw error;
	}
}
