// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { dropSession, getAccess, redirectToSignIn } from '../auth';
import { getConfig, isDemo } from '../config';
import { AdminApiError, type AdminApi, type Administrator } from './admin-api';
import type { SignedInAdministrator } from '../../shared/lib/administrator';
import { httpAdminApi } from './http';

export type { AdminApi } from './admin-api';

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
 * people without a role to a page that says so. Layouts are not rendered again on navigation, so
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

/** Who is signed in, for the menu and the settings. */
export const describeAdministrator = cache(
	async ({ api, me }: PageContext): Promise<SignedInAdministrator> => {
		try {
			const user = await api.getUser('system', me.subject);
			const { displayName: name, email, mfa, lastLoginAt, createdAt } = user;
			return { role: me.role, profile: { name, email, mfa, lastLoginAt, createdAt } };
		} catch (error) {
			if (error instanceof AdminApiError) return { role: me.role, profile: null };
			throw error;
		}
	},
);

/** For pages: an object that does not exist is a 404 page, anything else an error page. */
export async function orNotFound<T>(result: Promise<T>): Promise<T> {
	try {
		return await result;
	} catch (error) {
		if (error instanceof AdminApiError && error.code === 'not_found') notFound();
		throw error;
	}
}
