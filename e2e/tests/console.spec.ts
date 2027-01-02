// SPDX-License-Identifier: Apache-2.0
import type { Page, Request } from '@playwright/test';
import {
	checkAccessibility,
	codeFrom,
	enterPassword,
	expect,
	linkFor,
	openConsole,
	ORIGINS,
	PASSWORD,
	started,
	test,
	title,
	uniqueEmail,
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

test('creates an application, shows its secret once, and edits it', async ({ page }) => {
	const clientId = `app-${crypto.randomUUID().slice(0, 8)}`;
	await openConsole(page, `${ORIGINS.console}/realms/default/new-application`);
	await page.getByLabel('Name').fill('My shop');
	await page.getByLabel('Client ID').fill(clientId);
	const confirmPage = page.getByLabel('Page that confirms an email address');
	const resetPage = page.getByLabel('Page that sets a new password');
	await confirmPage.fill('http://shop.example.com/verify');
	await resetPage.fill('https://shop.example.com/reset');
	await page.getByRole('button', { name: 'Create application' }).click();
	await expect(page.getByText('The address must start with https://')).toBeVisible();
	await checkAccessibility(page);
	await confirmPage.fill('https://shop.example.com/verify');
	await page.getByRole('button', { name: 'Create application' }).click();
	await expect(title(page, 'My shop is ready')).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Client secret' })).toHaveValue(
		/^[A-Za-z0-9_-]{43}$/,
	);
	// What the server of the site needs, all in one place.
	await expect(page.getByLabel('API address')).toHaveValue(
		`${ORIGINS.auth}/realms/default/api/v1`,
	);
	await checkAccessibility(page);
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

	const save = page.getByRole('button', { name: 'Save changes' });
	await resetPage.fill('https://*.example.com/reset');
	await expect(page.getByText('Wildcards don’t work.')).toBeVisible();
	await expect(save).toBeDisabled();
	await resetPage.fill('https://shop.example.com/new-password');
	await save.click();
	await expect(page.getByText('Changes saved')).toBeVisible();
	await page.reload();
	await expect(resetPage).toHaveValue('https://shop.example.com/new-password');
});

test('SEC-API-02: the application of the console itself is only shown', async ({ page }) => {
	await openConsole(page, `${ORIGINS.console}/realms/system/applications`);
	await expect(page).toHaveURL(`${ORIGINS.console}/realms/system/applications/console`);
	await expect(page.getByText('This is the console you’re using now.')).toBeVisible();
	await expect(page.getByRole('textbox')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Create a new secret' })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Add application' })).toHaveCount(0);
	await checkAccessibility(page);
	await page.goto(`${ORIGINS.console}/realms/system/new-application`);
	await expect(page).toHaveURL(`${ORIGINS.console}/realms/system/applications/console`);
});

test('switches to another organization and stays in the section', async ({ page }) => {
	await openConsole(page, users);
	await page.getByRole('combobox', { name: 'Organization' }).selectOption('system');
	await expect(page).toHaveURL(`${ORIGINS.console}/realms/system/users`);
	await expect(page.getByRole('link', { name: /admin@example\.test/ })).toBeVisible();
});

test('finds a user, ends their sessions and disables them', async ({ page }) => {
	await openConsole(page, users);
	await page.getByRole('searchbox').fill('carol');
	await page.getByRole('link', { name: /carol@example\.test/ }).click();
	await expect(page.getByText('Active, can sign in')).toBeVisible();
	const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
	await expect(trail).toContainText('Organization: default');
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
	await page.getByRole('button', { name: /Account menu.*Olena Admin/ }).click();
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

test('the account menu shows who is signed in and leads to the settings', async ({ page }) => {
	await openConsole(page, users, 'reader@example.test');
	await page.getByRole('button', { name: /Account menu.*Petr Reader/ }).click();
	const menu = page.locator('#user-menu');
	await expect(menu.getByText('Viewer')).toBeVisible();
	await checkAccessibility(page);
	await menu.getByRole('link', { name: 'Settings' }).click();
	await expect(title(page, 'Settings')).toBeVisible();
	await expect(menu).toBeHidden();
	await expect(page.getByText('Can look at everything and change nothing.')).toBeVisible();
	await checkAccessibility(page);
	await page.getByRole('main').getByRole('button', { name: 'Dark theme' }).click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await page.getByRole('link', { name: 'Back to the console' }).click();
	// To the applications of the only organization, or to the list when other tests have made more.
	await expect(page).toHaveURL(/\/(realms\/default\/applications.*|organizations)$/);
});

/** Creates an account for the console, up to the first page behind the sign-in. */
async function signUp(page: Page, email: string, start = `${ORIGINS.console}/`) {
	await page.goto(start);
	await page.getByRole('button', { name: 'Create an account' }).click();
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(title(page, 'Check your email')).toBeVisible();
	await page.goto(await linkFor(email));
	await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
	await page.getByRole('button', { name: 'Confirm email' }).click();
	await expect(title(page, 'Email confirmed')).toBeVisible();
	await page.getByRole('link', { name: 'Open the console' }).click();
	await enterPassword(page, email);
	await page.getByRole('button', { name: 'Set up now' }).click();
	const key = await page.getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/).innerText();
	await page.getByLabel('6-digit code').fill(codeFrom(key.replaceAll(' ', '')));
	await page.getByRole('button', { name: 'Confirm' }).click();
	await started(page);
}

test('a new account has no rights until it creates its own organization', async ({ page }) => {
	const slug = `shop-${crypto.randomUUID().slice(0, 8)}`;
	await signUp(page, uniqueEmail('founder'));
	await expect(title(page, 'Organizations')).toBeVisible();
	await expect(page.getByText('You’re not in any organization yet')).toBeVisible();
	await checkAccessibility(page);
	// Organizations of others do not exist for them, whatever address they type.
	for (const path of ['default/users', 'system/users', 'default/members', 'default/audit']) {
		await page.goto(`${ORIGINS.console}/realms/${path}`);
		await expect(title(page, 'This page doesn’t exist')).toBeVisible();
	}
	const read = await page.request.get(`${ORIGINS.console}/api/realms/default/users`);
	expect(read.status()).toBe(404);

	await page.getByRole('link', { name: 'Go to the console' }).click();
	await page.getByRole('link', { name: 'Create organization' }).click();
	const shortName = page.getByLabel('Short name');
	await started(page);
	await page.getByRole('textbox', { name: 'Name', exact: true }).fill('My Šhop');
	await expect(shortName).toHaveValue('my-shop');
	await shortName.fill('admin');
	const submit = page.getByRole('button', { name: 'Create organization' });
	await submit.click();
	await expect(page.getByText('Names such as “admin” are reserved.')).toBeVisible();
	await checkAccessibility(page);
	await shortName.fill(slug);
	await submit.click();
	await expect(page).toHaveURL(`${ORIGINS.console}/realms/${slug}/applications`);
	await expect(page.getByRole('link', { name: 'Add application' })).toBeVisible();
	await page.getByRole('button', { name: /Account menu/ }).click();
	await expect(page.locator('#user-menu').getByText('Owner')).toBeVisible();
});

test('an owner invites a person, who joins, and removes them again', async ({ page, browser }) => {
	const slug = `team-${crypto.randomUUID().slice(0, 8)}`;
	const guest = uniqueEmail('guest');
	await openConsole(page, `${ORIGINS.console}/organizations/new`);
	await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Team');
	await page.getByLabel('Short name').fill(slug);
	await page.getByRole('button', { name: 'Create organization' }).click();
	await page.getByRole('link', { name: 'Team', exact: true }).click();
	await expect(title(page, 'Team')).toBeVisible();
	await page.getByLabel('Email').fill(guest);
	await page.getByRole('button', { name: 'Send invitation' }).click();
	await expect(page.getByText(`Invitation sent to ${guest}.`)).toBeVisible();
	await expect(page.getByRole('button', { name: /Withdraw the invitation/ })).toBeVisible();
	await checkAccessibility(page);
	// The only owner stays.
	await page.getByRole('button', { name: 'Leave the organization' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: /Leave/ }).click();
	await expect(page.getByText('An organization needs an owner.')).toBeVisible();

	const context = await browser.newContext({ ignoreHTTPSErrors: true });
	const theirs = await context.newPage();
	await signUp(theirs, guest, await linkFor(guest));
	await expect(theirs.getByText(/admin@example\.test invites you/)).toBeVisible();
	await checkAccessibility(theirs);
	await theirs.getByRole('button', { name: 'Accept' }).click();
	await expect(theirs).toHaveURL(`${ORIGINS.console}/realms/${slug}/applications`);
	await expect(theirs.getByRole('link', { name: 'Add application' })).toBeHidden();
	await theirs.goto(`${ORIGINS.console}/realms/${slug}/members`);
	await expect(theirs.getByRole('main').getByText(guest)).toBeVisible();
	await expect(theirs.getByRole('button', { name: 'Send invitation' })).toBeHidden();

	await page.reload();
	await page.getByRole('button', { name: `Change the roles of ${guest}` }).click();
	await page.getByRole('checkbox', { name: 'Administrator' }).check();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('button', { name: `Change the roles of ${guest}` })).toBeVisible();
	await theirs.goto(`${ORIGINS.console}/realms/${slug}/applications`);
	await expect(theirs.getByRole('link', { name: 'Add application' })).toBeVisible();
	await page.getByRole('button', { name: `Remove ${guest}` }).click();
	await checkAccessibility(page);
	await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
	await expect(page.getByText(guest)).toHaveCount(0);
	await theirs.reload();
	await expect(title(theirs, 'This page doesn’t exist')).toBeVisible();
	await context.close();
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
	await expect(title(page, 'Choose a user')).toBeVisible();
});

test('a callback that this browser did not ask for signs nobody in', async ({ page, context }) => {
	await page.goto(`${ORIGINS.console}/auth/callback?code=stolen&state=stolen`);
	await expect(title(page, 'Sign-in didn’t finish')).toBeVisible();
	await checkAccessibility(page);
	expect((await context.cookies()).map(({ name }) => name)).not.toContain('__Host-vrata-console');
});
