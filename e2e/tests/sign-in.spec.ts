// SPDX-License-Identifier: Apache-2.0
// The sign-in pages, which only the administrators see (ADR-0023).
import type { Page } from '@playwright/test';
import {
	checkAccessibility,
	codeFor,
	enterPassword,
	expect,
	linkFor,
	openConsole,
	ORIGINS,
	PASSWORD,
	test,
	title,
	uniqueEmail,
} from './helpers.ts';

const users = `${ORIGINS.console}/realms/default/users`;
const signIn = 'Sign in to Vrata console';

async function signOut(page: Page) {
	await page.getByRole('button', { name: /Account menu/ }).click();
	await page.locator('#user-menu').getByRole('button', { name: 'Sign out' }).click();
	await expect(title(page, 'Sign out?')).toBeVisible();
}

test('signs in with a password and a code, and signs out', async ({ page }) => {
	const email = 'reader@example.test';
	await page.goto(users);
	await expect(title(page, signIn)).toBeVisible();
	// An account that somebody opens here has no rights: console.spec.ts, and SEC-ORG-01 in admin-api.
	await expect(page.getByRole('button', { name: 'Create an account' })).toBeVisible();
	await checkAccessibility(page);
	await enterPassword(page, email, 'not the password');
	await expect(page.getByText('Wrong email or password.')).toBeVisible();
	await enterPassword(page, email);
	await expect(title(page, 'Enter the code from your app')).toBeVisible();
	await checkAccessibility(page);
	const right = await codeFor(email);
	await page.getByLabel('6-digit code').fill(right === '000000' ? '111111' : '000000');
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.getByText('That code didn’t work.')).toBeVisible();
	await page.getByLabel('6-digit code').fill(await codeFor(email));
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(page).toHaveURL(users);

	await signOut(page);
	// SEC-SESS-03: the secret of this sign-out is not left in the address bar.
	await expect(page).toHaveURL(`${ORIGINS.auth}/realms/system/account/logout`);
	await checkAccessibility(page);
	await page.getByRole('button', { name: 'Sign out' }).click();
	// The session at the idp is over: the console asks for the password again.
	await expect(title(page, signIn)).toBeVisible();
});

test('SEC-AUTH-04: does the work the idp asks for, without a word to the user', async ({
	page,
}) => {
	const answers: number[] = [];
	page.on('response', (response) => {
		if (response.url().endsWith('/api/password')) answers.push(response.status());
	});
	await page.goto(users);
	await enterPassword(page, 'under-attack@example.test');
	await expect(page.getByText('Wrong email or password.')).toBeVisible();
	expect(answers).toEqual([403, 401]);
});

test('stays signed in when the user changes their mind', async ({ page }) => {
	await openConsole(page, users, 'reader@example.test');
	await signOut(page);
	await page.getByRole('button', { name: 'Stay signed in' }).click();
	// Only the session of the console ended: the way back in needs no password.
	await expect(page).toHaveURL(`${ORIGINS.console}/organizations`);
	await expect(page.getByRole('button', { name: /Account menu.*Petr Reader/ })).toBeVisible();
});

test('finishes without asking when nobody is signed in, and only once', async ({ page }) => {
	const query = new URLSearchParams({
		client_id: 'console',
		post_logout_redirect_uri: `${ORIGINS.console}/`,
	});
	await page.goto(
		`${ORIGINS.auth}/realms/system/protocol/openid-connect/logout?${query.toString()}`,
	);
	await expect(title(page, signIn)).toBeVisible();
	await page.goto(`${ORIGINS.auth}/realms/system/account/logout`);
	await expect(title(page, 'This sign-out has expired')).toBeVisible();
	await checkAccessibility(page);
});

test('leads back to sign-in from the step beside it', async ({ page }) => {
	await page.goto(users);
	await page.getByRole('button', { name: 'Forgot password?' }).click();
	const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
	await checkAccessibility(page);
	await trail.getByRole('button', { name: 'Sign in' }).click();
	await expect(title(page, signIn)).toBeVisible();
	await expect(trail).toBeHidden();
});

test('SEC-AUTH-03: asking for a reset looks the same for an unknown e-mail', async ({ page }) => {
	const known = 'forgetful@example.test';
	for (const email of [known, uniqueEmail('unknown')]) {
		await page.goto(users);
		await page.getByRole('button', { name: 'Forgot password?' }).click();
		await page.getByLabel('Email').fill(email);
		await page.getByRole('button', { name: 'Send link' }).click();
		await expect(title(page, 'Check your email')).toBeVisible();
		await expect(page.getByText(`If ${email} has an account`)).toBeVisible();
	}
	const link = await linkFor(known);
	await page.goto(link);
	await expect(title(page, 'Choose a new password')).toBeVisible();
	// SEC-AUTH-06: the token leaves the address bar at once.
	await expect(page).toHaveURL(`${ORIGINS.auth}/realms/system/account/reset-password`);
	await checkAccessibility(page);
	const save = async (password: string) => {
		await page.getByLabel('New password').fill(password);
		await page.getByRole('button', { name: 'Save password' }).click();
	};
	await save('password password');
	await expect(page.getByText('on a list of common or leaked passwords')).toBeVisible();
	await save(`${PASSWORD}-2`);
	await expect(title(page, 'Password saved')).toBeVisible();
	await page.goto('about:blank');
	await page.goto(link);
	await save(`${PASSWORD}-3`);
	await expect(title(page, 'This link no longer works')).toBeVisible();

	await page.goto(users);
	await enterPassword(page, known, `${PASSWORD}-2`);
	await expect(title(page, 'Enter the code from your app')).toBeVisible();
});

test('says so when a sign-in has expired or belongs to another browser', async ({ page }) => {
	await page.goto('/realms/system/interaction/not-a-real-one');
	await expect(title(page, 'This sign-in has expired')).toBeVisible();
	const unknown = await page.goto('/realms/nope/interaction/abc');
	expect(unknown?.status()).toBe(404);
});

test('speaks the language of the browser', async ({ browser }) => {
	for (const [locale, name, direction] of [
		['de-DE', 'Bei Vrata console anmelden', 'ltr'],
		['uk-UA', 'Vrata console', 'ltr'],
		['pt-BR', 'Entrar em Vrata console', 'ltr'],
		['ja-JP', 'Vrata console にログイン', 'ltr'],
		['ar-EG', 'تسجيل الدخول إلى Vrata console', 'rtl'],
	] as const) {
		const context = await browser.newContext({ locale, ignoreHTTPSErrors: true });
		const page = await context.newPage();
		await page.goto(users);
		await expect(page.locator('html')).toHaveAttribute('lang', locale.slice(0, 2));
		await expect(page.locator('html')).toHaveAttribute('dir', direction);
		await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
		await context.close();
	}
});
