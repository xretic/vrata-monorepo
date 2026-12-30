// SPDX-License-Identifier: Apache-2.0
import {
	checkAccessibility,
	enterPassword,
	expect,
	linkFor,
	ORIGINS,
	PASSWORD,
	started,
	test,
	title,
	uniqueEmail,
} from './helpers.ts';

test('signs in through an app, refreshes and signs out', async ({ page }) => {
	await page.goto(ORIGINS.demo);
	await page.getByRole('link', { name: 'Sign in with Vrata' }).click();
	await expect(title(page, 'Sign in to Demo app')).toBeVisible();
	await checkAccessibility(page);

	await enterPassword(page, 'alice@example.test', 'not the password');
	await expect(page.getByText('Wrong email or password.')).toBeVisible();
	await enterPassword(page, 'alice@example.test');

	await expect(title(page, 'Demo app wants access')).toBeVisible();
	await expect(page.getByRole('listitem')).toHaveCount(4);
	await checkAccessibility(page);
	await page.getByRole('button', { name: 'Allow' }).click();

	await expect(title(page, 'You’re signed in')).toBeVisible();
	await expect(page).toHaveURL(`${ORIGINS.demo}/`);
	const info = page.getByRole('region', { name: 'User info' });
	await expect(info).toContainText('alice@example.test');
	await checkAccessibility(page);

	await page.getByRole('button', { name: 'Refresh tokens' }).click();
	await expect(page.getByText('Tokens refreshed: 1')).toBeVisible();
	await expect(info).toContainText('Alice Novak');

	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(title(page, 'Sign out?')).toBeVisible();
	// SEC-SESS-03: the secret of this sign-out is not left in the address bar.
	await expect(page).toHaveURL(`${ORIGINS.auth}/realms/default/account/logout`);
	await checkAccessibility(page);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page.getByRole('link', { name: 'Sign in with Vrata' })).toBeVisible();
	// The session at the idp is over: the app asks for the password again.
	await page.goto(`${ORIGINS.demo}/auth/login`);
	await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
});

test('SEC-AUTH-04: does the work the idp asks for, without a word to the user', async ({
	page,
}) => {
	const answers: number[] = [];
	page.on('response', (response) => {
		if (response.url().endsWith('/api/password')) answers.push(response.status());
	});
	await page.goto(`${ORIGINS.demo}/auth/login`);
	await enterPassword(page, 'under-attack@example.test');
	await expect(page.getByText('Wrong email or password.')).toBeVisible();
	expect(answers).toEqual([403, 401]);
});

test('stays signed in when the user changes their mind', async ({ page }) => {
	await page.goto(`${ORIGINS.demo}/auth/login`);
	await enterPassword(page, 'alice@example.test');
	await page.getByRole('button', { name: 'Allow' }).click();
	await started(page, ORIGINS.demo);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await page.getByRole('button', { name: 'Stay signed in' }).click();
	await expect(page).toHaveURL(`${ORIGINS.demo}/`);
	// Only the app is signed out: it needs consent again, but no password.
	await page.goto(`${ORIGINS.demo}/auth/login`);
	await expect(title(page, 'Demo app wants access')).toBeVisible();
});

test('finishes without asking when nobody is signed in, and only once', async ({ page }) => {
	const query = new URLSearchParams({
		client_id: 'demo-rp',
		post_logout_redirect_uri: `${ORIGINS.demo}/`,
	});
	await page.goto(
		`${ORIGINS.auth}/realms/default/protocol/openid-connect/logout?${query.toString()}`,
	);
	await expect(page.getByRole('link', { name: 'Sign in with Vrata' })).toBeVisible();
	await page.goto(`${ORIGINS.auth}/realms/default/account/logout`);
	await expect(title(page, 'This sign-out has expired')).toBeVisible();
	await checkAccessibility(page);
});

test('goes back to the app when access is denied', async ({ page }) => {
	await page.goto(`${ORIGINS.demo}/auth/login`);
	await enterPassword(page, 'alice@example.test');
	await page.getByRole('button', { name: 'Deny' }).click();
	await expect(page.getByText('Sign-in didn’t finish.')).toBeVisible();
});

test('creates an account, confirms the e-mail and signs in', async ({ page }) => {
	const email = uniqueEmail('new');
	await page.goto(`${ORIGINS.demo}/auth/login`);
	await page.getByRole('button', { name: 'Create an account' }).click();
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password', { exact: true }).fill('password password');
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page.getByText('on a list of common or leaked passwords')).toBeVisible();
	await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(title(page, 'Check your email')).toBeVisible();
	await checkAccessibility(page);

	const link = await linkFor(email);
	await page.goto(link);
	// SEC-AUTH-06: the token leaves the address bar at once.
	await expect(page).toHaveURL(`${ORIGINS.auth}/realms/default/account/verify-email`);
	await checkAccessibility(page);
	const confirm = async (password: string) => {
		await page.getByLabel('Password', { exact: true }).fill(password);
		await page.getByRole('button', { name: 'Confirm email' }).click();
	};
	await confirm('not the password');
	await expect(page.getByText('That isn’t the password of this account.')).toBeVisible();
	await confirm(PASSWORD);
	await expect(title(page, 'Email confirmed')).toBeVisible();
	await page.goto('about:blank');
	await page.goto(link);
	await confirm(PASSWORD);
	await expect(title(page, 'This link no longer works')).toBeVisible();

	await page.goto(`${ORIGINS.demo}/auth/login`);
	await enterPassword(page, email);
	await page.getByRole('button', { name: 'Allow' }).click();
	await expect(page.getByRole('region', { name: 'User info' })).toContainText(email);
});

test('SEC-AUTH-12: the owner of a mailbox takes over an account that a stranger prepared', async ({
	page,
}) => {
	const email = uniqueEmail('squatted');
	await page.goto(`${ORIGINS.demo}/auth/login`);
	await page.getByRole('button', { name: 'Create an account' }).click();
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password', { exact: true }).fill(`${PASSWORD}-stranger`);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(title(page, 'Check your email')).toBeVisible();

	const first = await linkFor(email);
	await page.goto(first);
	await page.getByRole('button', { name: 'I don’t know the password' }).click();
	await page.getByLabel('Email').fill(email);
	await page.getByRole('button', { name: 'Send link' }).click();
	await expect(title(page, 'Check your email')).toBeVisible();
	await expect.poll(() => linkFor(email)).not.toBe(first);
	await page.goto(await linkFor(email));
	await page.getByLabel('New password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Save password' }).click();
	await expect(title(page, 'Password saved')).toBeVisible();

	await page.goto(`${ORIGINS.demo}/auth/login`);
	await enterPassword(page, email, `${PASSWORD}-stranger`);
	await expect(page.getByText('Wrong email or password.')).toBeVisible();
	await enterPassword(page, email);
	await expect(title(page, 'Demo app wants access')).toBeVisible();
});

test('leads back to sign-in from the steps beside it', async ({ page }) => {
	await page.goto(`${ORIGINS.demo}/auth/login`);
	for (const step of ['Forgot password?', 'Create an account']) {
		await page.getByRole('button', { name: step }).click();
		const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
		await checkAccessibility(page);
		await trail.getByRole('button', { name: 'Sign in' }).click();
		await expect(title(page, 'Sign in to Demo app')).toBeVisible();
		await expect(trail).toBeHidden();
	}
});

test('SEC-AUTH-03: asking for a reset looks the same for an unknown e-mail', async ({ page }) => {
	for (const email of ['bohdan@example.test', uniqueEmail('unknown')]) {
		await page.goto(`${ORIGINS.demo}/auth/login`);
		await page.getByRole('button', { name: 'Forgot password?' }).click();
		await page.getByLabel('Email').fill(email);
		await page.getByRole('button', { name: 'Send link' }).click();
		await expect(title(page, 'Check your email')).toBeVisible();
		await expect(page.getByText(`If ${email} has an account`)).toBeVisible();
	}
	await page.goto(await linkFor('bohdan@example.test'));
	await expect(title(page, 'Choose a new password')).toBeVisible();
	await checkAccessibility(page);
	await page.getByLabel('New password').fill(`${PASSWORD}-2`);
	await page.getByRole('button', { name: 'Save password' }).click();
	await expect(title(page, 'Password saved')).toBeVisible();

	await page.goto(`${ORIGINS.demo}/auth/login`);
	await enterPassword(page, 'bohdan@example.test', `${PASSWORD}-2`);
	await expect(title(page, 'Demo app wants access')).toBeVisible();
});

test('says so when a sign-in has expired or belongs to another browser', async ({ page }) => {
	await page.goto('/realms/default/interaction/not-a-real-one');
	await expect(title(page, 'This sign-in has expired')).toBeVisible();
	const unknown = await page.goto('/realms/nope/interaction/abc');
	expect(unknown?.status()).toBe(404);
});

test('speaks the language of the browser', async ({ browser }) => {
	for (const [locale, name] of [
		['de-DE', 'Bei Demo app anmelden'],
		['uk-UA', 'Demo app'],
	] as const) {
		const context = await browser.newContext({ locale, ignoreHTTPSErrors: true });
		const page = await context.newPage();
		await page.goto(`${ORIGINS.demo}/auth/login`);
		await expect(page.locator('html')).toHaveAttribute('lang', locale.slice(0, 2));
		await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
		await context.close();
	}
});
