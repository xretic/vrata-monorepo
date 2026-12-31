// SPDX-License-Identifier: Apache-2.0
import type { Request } from '@playwright/test';
import {
	checkAccessibility,
	codeFrom,
	enterPassword,
	expect,
	linkFor,
	openConsole,
	ORIGINS,
	PASSWORD,
	test,
	title,
} from './helpers.ts';

const users = `${ORIGINS.console}/realms/default/users`;
const applications = `${ORIGINS.console}/realms/default/applications`;

test('SEC-SESS-04: no token reaches the browser', async ({ page, context }) => {
	const bodies: Promise<string>[] = [];
	// Only answers that arrived completely: the body of a cancelled prefetch never ends.
	const collect = (request: Request) => {
		if (!request.url().startsWith(ORIGINS.console)) return;
		bodies.push(
			request.response().then((response) => {
				return response === null || response.status() >= 300 ? '' : response.text();
			}),
		);
	};
	page.on('requestfinished', collect);
	await openConsole(page, users);
	await expect(page).toHaveURL(users);
	await expect(title(page, 'Choose a user')).toBeVisible();

	const stored = await page.evaluate(() =>
		JSON.stringify([
			document.cookie,
			Object.entries(localStorage),
			Object.entries(sessionStorage),
		]),
	);
	// Both the JWTs of the idp and the console's own encrypted values start like this.
	const token = /eyJ[A-Za-z0-9_-]{10,}/;
	expect(stored).not.toMatch(token);
	expect(stored).not.toContain('vrata-console');
	// Everything the page loads has arrived; a body still being read when the test ends fails it.
	await page.waitForLoadState('networkidle');
	page.off('requestfinished', collect);
	const received = (await Promise.all(bodies)).join('\n');
	expect(received).toContain('alice@example.test');
	expect(received).not.toMatch(token);

	// SEC-SESS-01
	const cookie = (await context.cookies()).find(({ name }) => name === '__Host-vrata-console');
	expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
	expect(cookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
});

test('the bare address opens a realm that exists', async ({ page }) => {
	await openConsole(page, `${ORIGINS.console}/`);
	await expect(page).toHaveURL(new RegExp(`^${applications}(/|$)`));
	await expect(page.getByRole('link', { name: 'Add application' })).toBeVisible();
});

test('creates an application, shows its secret once, and edits it', async ({ page }) => {
	const clientId = `app-${crypto.randomUUID().slice(0, 8)}`;
	await openConsole(page, `${ORIGINS.console}/realms/default/new-application`);
	await page.getByLabel('Name').fill('My shop');
	await page.getByLabel('Client ID').fill(clientId);
	await page.getByLabel('Redirect URI').fill('https://shop.example.com/cb');
	await checkAccessibility(page);
	await page.getByRole('button', { name: 'Create application' }).click();
	await expect(title(page, 'My shop is ready')).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Client secret' })).toHaveValue(
		/^[A-Za-z0-9_-]{43}$/,
	);
	await page.getByRole('link', { name: 'Open the application' }).click();
	await expect(page).toHaveURL(`${applications}/${clientId}`);
	await expect(title(page, 'My shop')).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Client secret' })).toHaveCount(0);
	await checkAccessibility(page);

	await page.getByRole('button', { name: 'Create a new secret' }).click();
	const dialog = page.getByRole('alertdialog', { name: 'Replace the secret of My shop?' });
	await expect(dialog).toBeVisible();
	await checkAccessibility(page);
	await dialog.getByRole('button', { name: 'Replace secret' }).click();
	await expect(page.getByLabel('New client secret')).toHaveValue(/^[A-Za-z0-9_-]{43}$/);

	await page.getByRole('button', { name: 'Add a URI' }).click();
	await page.getByLabel('Redirect URI 2').fill('https://shop.example.com/cb2');
	await page.getByRole('button', { name: 'Save changes' }).click();
	await expect(page.getByText('Changes saved')).toBeVisible();
	await page.reload();
	await expect(page.getByLabel('Redirect URI 2')).toHaveValue('https://shop.example.com/cb2');
});

test('finds a user, ends their sessions and disables them', async ({ page }) => {
	await openConsole(page, users);
	await page.getByRole('searchbox').fill('carol');
	await page.getByRole('link', { name: /carol@example\.test/ }).click();
	await expect(page.getByText('Active, can sign in')).toBeVisible();
	const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
	await expect(trail).toContainText('Realm: default');
	await trail.getByRole('link', { name: 'Users' }).click();
	await expect(title(page, 'Choose a user')).toBeVisible();
	await expect(trail.getByRole('link')).toHaveCount(0);
	await page.goBack();
	await page.getByRole('button', { name: 'End all sessions' }).click();
	await expect(page.getByText('Sessions and tokens ended: 1.')).toBeVisible();
	await page.getByRole('button', { name: 'Disable user' }).click();
	const dialog = page.getByRole('alertdialog', { name: 'Disable carol@example.test?' });
	await checkAccessibility(page);
	await dialog.getByRole('button', { name: 'Disable user' }).click();
	await expect(page.getByText('Disabled, can’t sign in')).toBeVisible();
	await page.reload();
	await expect(page.getByRole('rowheader', { name: 'User disabled' })).toBeVisible();
	await page.goto(`${ORIGINS.console}/realms/default/audit`);
	await expect(title(page, 'Audit log')).toBeVisible();
	await checkAccessibility(page);
});

test('a role that may only read sees no buttons that change things', async ({ page }) => {
	await openConsole(page, applications, 'reader@example.test');
	await expect(page.getByText('Your role can view this but not change it.')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Add application' })).toBeHidden();
});

test('SEC-SESS-04: signs out here and at the idp, with no token in an address', async ({
	page,
	context,
}) => {
	const seen: string[] = [];
	page.on('request', (request) => seen.push(request.url()));
	await openConsole(page, users);
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(page.getByText('admin@example.test')).toBeVisible();
	const before = await context.cookies();
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(title(page, 'Sign out?')).toBeVisible();
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(title(page, 'Sign in to Vrata console')).toBeVisible();
	expect(seen.join('\n')).toContain('/protocol/openid-connect/logout?');
	expect(seen.join('\n')).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
	// The old session is gone on the server too.
	await context.addCookies(before);
	expect((await page.request.get(`${ORIGINS.console}/api/realms/default/users`)).status()).toBe(
		401,
	);
});

test('tells someone without a role, and lets them leave', async ({ page }) => {
	await openConsole(page, users, 'nobody@example.test');
	await expect(title(page, 'You can’t use this console')).toBeVisible();
	await checkAccessibility(page);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(title(page, 'Sign out?')).toBeVisible();
});

test('the first administrator sets a password and an authenticator app', async ({ page }) => {
	await page.goto(await linkFor('first@example.test'));
	await page.getByLabel('New password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Save password' }).click();
	await expect(title(page, 'Password saved')).toBeVisible();

	await page.goto(users);
	await enterPassword(page, 'first@example.test');
	await expect(title(page, 'Set up your authenticator app')).toBeVisible();
	await page.getByRole('button', { name: 'Set up now' }).click();
	await expect(
		page.getByRole('img', { name: 'QR code for the authenticator app' }),
	).toBeVisible();
	await checkAccessibility(page);
	const key = await page.getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/).innerText();
	await page.getByLabel('6-digit code').fill(codeFrom(key.replaceAll(' ', '')));
	await page.getByRole('button', { name: 'Confirm' }).click();
	await page.getByRole('button', { name: 'Allow' }).click();
	await expect(title(page, 'Choose a user')).toBeVisible();
});

test('a callback that this browser did not ask for signs nobody in', async ({ page, context }) => {
	await page.goto(`${ORIGINS.console}/auth/callback?code=stolen&state=stolen`);
	await expect(title(page, 'Sign-in didn’t finish')).toBeVisible();
	await checkAccessibility(page);
	expect((await context.cookies()).map(({ name }) => name)).not.toContain('__Host-vrata-console');
});
