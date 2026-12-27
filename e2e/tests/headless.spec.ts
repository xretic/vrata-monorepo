// SPDX-License-Identifier: Apache-2.0
// B1.32: the demo app with its own forms (ADR-0022).
import type { Page } from '@playwright/test';
import {
	checkAccessibility,
	codeFor,
	enterPassword,
	expect,
	linkFor,
	ORIGINS,
	PASSWORD,
	test,
	title,
	uniqueEmail,
} from './helpers.ts';

/** Everything the browser asks for, except from the demo app itself. */
function requestsElsewhere(page: Page): string[] {
	const elsewhere: string[] = [];
	page.on('request', (request) => {
		const { protocol, origin } = new URL(request.url());
		if (protocol !== 'data:' && origin !== ORIGINS.demo) elsewhere.push(origin);
	});
	return elsewhere;
}

async function choosePassword(page: Page, button: string, password = PASSWORD) {
	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByRole('button', { name: button }).click();
}

test('SEC-API-07: registers, signs in, refreshes and signs out without visiting Vrata', async ({
	page,
}) => {
	const elsewhere = requestsElsewhere(page);
	const email = uniqueEmail('erin');
	await page.goto(ORIGINS.demo);
	await page.getByRole('link', { name: 'Use our own form' }).click();
	await expect(title(page, 'Sign in to the demo app')).toBeVisible();
	await checkAccessibility(page);

	await page.getByRole('link', { name: 'Create an account' }).click();
	await expect(title(page, 'Create an account')).toBeVisible();
	await page.getByLabel('Email').fill(email);
	await choosePassword(page, 'Create account', 'short');
	await expect(page.getByText('at least 15 characters')).toBeVisible();
	await choosePassword(page, 'Create account');
	await expect(page.getByText('Check your inbox')).toBeVisible();

	// SEC-API-06: the link leads to the page an administrator registered for this app.
	const link = await linkFor(email);
	expect(link).toContain(`${ORIGINS.demo}/account/verify-email#token=`);
	await page.goto(link);
	await expect(title(page, 'Confirm your email')).toBeVisible();
	// SEC-AUTH-06: the token is not left in the address bar.
	await expect(page).toHaveURL(`${ORIGINS.demo}/account/verify-email`);
	await checkAccessibility(page);
	await choosePassword(page, 'Confirm email');
	await expect(page.getByText('Your email is confirmed.')).toBeVisible();

	await page.getByRole('link', { name: 'Sign in' }).click();
	await enterPassword(page, email, 'not the password');
	await expect(page.getByText('That is not right.')).toBeVisible();
	await enterPassword(page, email);
	await expect(title(page, 'You’re signed in')).toBeVisible();
	await expect(page.getByRole('region', { name: 'User info' })).toContainText(email);

	await page.getByRole('button', { name: 'Refresh tokens' }).click();
	await expect(page.getByText('Tokens refreshed: 1')).toBeVisible();
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page.getByRole('link', { name: 'Use our own form' })).toBeVisible();
	expect(elsewhere).toEqual([]);
});

test('SEC-API-04: asks for the code of the authenticator app', async ({ page }) => {
	const email = 'dana@example.test';
	await page.goto(`${ORIGINS.demo}/account/sign-in`);
	await enterPassword(page, email);
	const code = page.getByLabel('6-digit code');
	await expect(code).toBeVisible();
	await checkAccessibility(page);
	// The password alone signs nobody in.
	const other = await page.context().newPage();
	await other.goto(ORIGINS.demo);
	await expect(title(other, 'Vrata demo app')).toBeVisible();

	const right = await codeFor(email);
	await code.fill(right === '000000' ? '111111' : '000000');
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.getByText('That is not right.')).toBeVisible();
	await code.fill(await codeFor(email));
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(title(page, 'You’re signed in')).toBeVisible();
	await expect(page.getByRole('region', { name: 'ID token' })).toContainText('vrata:loa:2');
});

test('replaces a forgotten password through the link of the mail, once', async ({ page }) => {
	const email = 'emil@example.test';
	const password = `${PASSWORD}-new`;
	await page.goto(`${ORIGINS.demo}/account/forgot-password`);
	await page.getByLabel('Email').fill(email);
	await page.getByRole('button', { name: 'Send a link' }).click();
	await expect(page.getByText('Check your inbox')).toBeVisible();

	const link = await linkFor(email);
	await page.goto(link);
	await choosePassword(page, 'Save password', password);
	await expect(page.getByText('Your password is changed.')).toBeVisible();
	await page.goto(ORIGINS.demo);
	await page.goto(link);
	await choosePassword(page, 'Save password', password);
	await expect(page.getByText('This link has expired or was already used.')).toBeVisible();

	await page.goto(`${ORIGINS.demo}/account/sign-in`);
	await enterPassword(page, email, password);
	await expect(title(page, 'You’re signed in')).toBeVisible();
});

test('SEC-SESS-03: the forms take nothing from another site', async ({ request }) => {
	const data = { email: 'alice@example.test', password: PASSWORD };
	for (const origin of ['https://evil.example', 'null']) {
		const response = await request.post(`${ORIGINS.demo}/api/account/sign-in`, {
			headers: { origin },
			data,
		});
		expect(response.status()).toBe(400);
		expect(response.headers()['set-cookie']).toBeUndefined();
	}
});
