// SPDX-License-Identifier: Apache-2.0
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';
import { z } from 'zod';
import { ORIGINS, PORTS, readGenerated } from '../backend/settings.ts';

export const { password: PASSWORD } = readGenerated();
export { expect, ORIGINS };

/** Every test fails if a page breaks its own Content Security Policy (SEC-WEB-01). */
export const test = base.extend<{ policy: undefined }>({
	policy: [
		async ({ page }, use) => {
			const broken: string[] = [];
			page.on('console', (message) => {
				if (message.text().includes('Content Security Policy')) broken.push(message.text());
			});
			page.on('pageerror', (error) => broken.push(error.message));
			await use(undefined);
			expect(broken).toEqual([]);
		},
		{ auto: true },
	],
});

const inbox = z.object({ link: z.string().optional(), totp: z.string().optional() });

async function readInbox(email: string) {
	const query = new URLSearchParams({ to: email }).toString();
	const response = await fetch(`http://127.0.0.1:${String(PORTS.mail)}/?${query}`);
	return inbox.parse(await response.json());
}

/** The link in the newest e-mail to this address. */
export async function linkFor(email: string): Promise<string> {
	const { link } = await readInbox(email);
	if (link === undefined) throw new Error(`no e-mail to ${email}`);
	return link;
}

/** The code the person's authenticator app shows now. */
export async function codeFor(email: string): Promise<string> {
	return codeFrom((await readInbox(email)).totp ?? '');
}

export const codeFrom = (secret: string) =>
	new TOTP({ secret: Secret.fromBase32(secret) }).generate();

/** Finds serious accessibility problems on the page as it is now. */
export async function checkAccessibility(page: Page) {
	const { violations } = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html ?? ''}`)).toEqual([]);
}

export const uniqueEmail = (name: string) =>
	`${name}-${crypto.randomUUID().slice(0, 8)}@example.test`;

export const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

export async function enterPassword(page: Page, email: string, password = PASSWORD) {
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Waits until React has taken over the page of an app: before that a click or a typed value is lost,
 * and Playwright is faster than any person.
 */
export async function started(page: Page, origin: string = ORIGINS.console) {
	// Not `waitForFunction`: the CSP forbids the `eval` it uses.
	await expect(async () => {
		expect(new URL(page.url()).origin).toBe(origin);
		const keys = await page.locator('main').evaluate((main) => Object.keys(main));
		expect(keys.join()).toContain('__react');
	}).toPass({ intervals: [50], timeout: 10_000 });
}

/** Signs an administrator in to the console, from the page they asked for back to it. */
export async function openConsole(page: Page, url: string, email = 'admin@example.test') {
	await page.goto(url);
	await enterPassword(page, email);
	await page.getByLabel('6-digit code').fill(await codeFor(email));
	await page.getByRole('button', { name: 'Confirm' }).click();
	await page.getByRole('button', { name: 'Allow' }).click();
	await started(page);
}
