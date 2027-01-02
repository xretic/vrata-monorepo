// SPDX-License-Identifier: Apache-2.0
// What people must be able to find: which cookies there are, what is stored, on what terms.
import { checkAccessibility, expect, ORIGINS, test, title } from './helpers.ts';

const users = `${ORIGINS.console}/realms/default/users`;
const SEEN = '__Host-vrata-cookie-notice';

test('tells about the cookies once, and sets one for that only when asked to', async ({ page }) => {
	await page.goto(users);
	const notice = page.getByRole('region', { name: 'Cookies' });
	await expect(notice).toBeVisible();
	await checkAccessibility(page);
	expect((await page.context().cookies()).map(({ name }) => name)).not.toContain(SEEN);

	await notice.getByRole('button', { name: 'Got it' }).click();
	await expect(notice).toBeHidden();
	await page.reload();
	await expect(page.getByLabel('Email')).toBeVisible();
	await expect(notice).toBeHidden();
});

test('names every cookie of a sign-in on the page about cookies', async ({ page }) => {
	await page.goto(users);
	await page.getByLabel('Language').selectOption('de');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	const cookies = await page.context().cookies();
	expect(cookies.length).toBeGreaterThan(2);

	await page.goto('/legal/cookies');
	const listed = await page.getByRole('rowheader').allTextContents();
	// The library adds a signature beside each of its own: `<name>.sig`.
	for (const { name } of cookies) expect(listed).toContain(name.replace(/\.sig$/, ''));
});

test('has the terms and the privacy policy, in a new tab from a form', async ({ page }) => {
	await page.goto(users);
	await page.getByRole('button', { name: 'Create an account' }).click();
	await page.getByLabel('Email').fill('somebody@example.test');
	const [terms] = await Promise.all([
		page.waitForEvent('popup'),
		page.getByRole('main').getByRole('link', { name: 'terms' }).click(),
	]);
	await expect(title(terms, 'Terms')).toBeVisible();
	await checkAccessibility(terms);
	await expect(page.getByLabel('Email')).toHaveValue('somebody@example.test');

	await page.goto('/legal/privacy');
	await expect(title(page, 'Privacy')).toBeVisible();
	await checkAccessibility(page);
	expect((await page.goto('/legal/nothing'))?.status()).toBe(404);
});
