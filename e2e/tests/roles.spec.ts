// SPDX-License-Identifier: Apache-2.0
// ADR-0025, ADR-0026: pictures, roles of an organization and changing its users, in the built console with its
// real Content Security Policy.
import type { Locator, Page } from '@playwright/test';
import {
	checkAccessibility,
	expect,
	openConsole,
	ORIGINS,
	started,
	test,
	title,
} from './helpers.ts';

const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64',
);
const picture = (buffer = PNG) => ({ name: 'me.png', mimeType: 'image/png', buffer });

/** A new organization: its creator is the owner. Opens one of its sections. */
async function ownOrganization(page: Page, section: string): Promise<string> {
	const slug = `roles-${crypto.randomUUID().slice(0, 8)}`;
	await openConsole(page, `${ORIGINS.console}/organizations/new`);
	await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Roles');
	await page.getByLabel('Short name').fill(slug);
	await page.getByRole('button', { name: 'Create organization' }).click();
	await page.getByRole('link', { name: section, exact: true }).click();
	return slug;
}

const tree = (page: Page) => page.getByRole('list', { name: 'Roles' });
const order = (page: Page) =>
	tree(page)
		.getByRole('listitem')
		.evaluateAll((rows) => rows.map((row) => row.textContent.replace(/\d+$/, '')));
const handle = (page: Page, name: string) => page.getByRole('button', { name: `Move ${name}` });

async function add(page: Page, name: string, kind = 'New role') {
	await page.getByRole('button', { name: kind }).click();
	const field = page.getByRole('textbox', { name: 'Name', exact: true });
	await expect(field).toHaveValue(kind);
	await field.fill(name);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(tree(page).getByText(name, { exact: true })).toBeVisible();
}

/** With the steps in between: the page follows the pointer. `part` is how far down the target. */
async function drag(page: Page, from: Locator, to: Locator, part: number) {
	const start = await from.boundingBox();
	const end = await to.boundingBox();
	if (start === null || end === null) throw new Error('not on the page');
	await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
	await page.mouse.down();
	await page.mouse.move(end.x + end.width / 2, end.y + end.height * part, { steps: 8 });
	await page.mouse.up();
}

test('an owner creates roles and groups, and puts them in order by dragging', async ({ page }) => {
	await ownOrganization(page, 'Roles');
	await expect(title(page, 'Roles')).toBeVisible();
	expect(await order(page)).toEqual(['Owner', 'Administrator', 'Viewer']);
	// Nobody moves the owner.
	await expect(handle(page, 'Owner')).toHaveCount(0);

	await add(page, 'Support', 'New group');
	await add(page, 'Agent');
	expect(await order(page)).toEqual(['Owner', 'Administrator', 'Viewer', 'Support', 'Agent']);
	await checkAccessibility(page);

	const row = (name: string) => tree(page).getByRole('listitem').filter({ hasText: name });
	// On the group: into it. On the upper edge of a role: above it.
	await drag(page, handle(page, 'Agent'), row('Support'), 0.5);
	await expect(page.getByRole('status').filter({ hasText: 'Agent moved.' })).toBeAttached();
	await drag(page, handle(page, 'Support'), row('Administrator'), 0.1);
	await expect
		.poll(() => order(page))
		.toEqual(['Owner', 'Support', 'Agent', 'Administrator', 'Viewer']);
	await page.reload();
	expect(await order(page)).toEqual(['Owner', 'Support', 'Agent', 'Administrator', 'Viewer']);

	// The same with the keyboard: out of the group, then down.
	await handle(page, 'Agent').press('ArrowLeft');
	await expect(page.getByRole('status').filter({ hasText: 'Agent moved.' })).toBeAttached();
	await handle(page, 'Agent').press('ArrowDown');
	await expect
		.poll(() => order(page))
		.toEqual(['Owner', 'Support', 'Administrator', 'Agent', 'Viewer']);
});

test('a role includes the permissions of a role inside it', async ({ page }) => {
	await ownOrganization(page, 'Roles');
	await add(page, 'Lead');
	await add(page, 'Agent');
	await page.getByLabel('See users').check();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Saved')).toBeVisible();
	await handle(page, 'Agent').press('ArrowRight');
	await expect(page.getByRole('status').filter({ hasText: 'Agent moved.' })).toBeAttached();
	await tree(page).getByRole('button', { name: /^Lead/ }).click();
	await expect(page.getByLabel('See users')).toBeChecked();
	await expect(page.getByLabel('See users')).toBeDisabled();
	await expect(page.getByText('Comes from a role inside this one')).toBeVisible();

	await page.getByRole('button', { name: 'Delete' }).click();
	const dialog = page.getByRole('alertdialog', { name: 'Delete Lead?' });
	await dialog.getByRole('button', { name: 'Delete' }).click();
	await expect.poll(() => order(page)).toEqual(['Owner', 'Administrator', 'Viewer', 'Agent']);
});

test('an organization gets a picture and another name', async ({ page }) => {
	const slug = await ownOrganization(page, 'Settings');
	await expect(title(page, 'Settings')).toBeVisible();
	const input = page.locator('input[type=file]');
	await input.setInputFiles(picture(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')));
	await expect(page.getByText('This file isn’t a picture that can be used.')).toBeVisible();

	await input.setInputFiles(picture());
	const shown = page.getByRole('main').locator('img');
	await expect(shown).toBeVisible();
	// It really came from our own address and could be drawn (SEC-WEB-01).
	await expect
		.poll(() => shown.evaluate((image: HTMLImageElement) => image.naturalWidth))
		.toBe(256);
	expect(await shown.getAttribute('src')).toMatch(
		new RegExp(`^/api/avatars/${slug}/[\\w-]{43}\\.(webp|jpg)$`),
	);
	await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Renamed');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Saved')).toBeVisible();
	await expect(page.getByRole('banner').getByText('Renamed').first()).toBeVisible();
	await checkAccessibility(page);

	// The browser keeps a picture: every new one has another address (ADR-0025).
	const address = await page.getByRole('main').locator('img').first().getAttribute('src');
	const answer = await page.request.get(new URL(address ?? '', ORIGINS.console).href);
	expect(answer.headers()['cache-control']).toBe('private, max-age=86400, immutable');

	await page.getByRole('button', { name: 'Remove picture' }).click();
	await expect(shown).toHaveCount(0);
});

test('an administrator changes a user: name, picture, password, roles', async ({ page }) => {
	await openConsole(page, `${ORIGINS.console}/realms/default/users`);
	await page.getByLabel('Find by email').fill('emil@');
	await page.getByRole('link', { name: /Emil Dvorak/ }).click();
	await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Emil D.');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(title(page, 'Emil D.')).toBeVisible();

	await page.getByLabel('Email', { exact: true }).fill('alice@example.test');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Another user already has this address.')).toBeVisible();
	await page.reload();

	await page.locator('input[type=file]').setInputFiles(picture());
	await expect(page.getByRole('main').locator('img').first()).toBeVisible();

	await page.getByLabel('New password').fill('short');
	await page.getByRole('button', { name: 'Set password' }).click();
	await expect(page.getByText('This password is too short or too common.')).toBeVisible();
	await page.getByLabel('New password').fill(`four words ${crypto.randomUUID()}`);
	await page.getByRole('button', { name: 'Set password' }).click();
	await expect(page.getByText(/^Password set\./)).toBeVisible();
	await expect(page.getByLabel('New password')).toHaveValue('');

	await page.getByRole('button', { name: 'Change the roles of emil@example.test' }).click();
	// The owner's role is for the team.
	await expect(page.getByRole('checkbox', { name: 'Owner' })).toHaveCount(0);
	await page.getByRole('checkbox', { name: 'Viewer' }).check();
	await checkAccessibility(page);
	await page.getByRole('list', { name: 'Roles of emil@example.test' }).waitFor();
	await page.getByRole('button', { name: 'Save' }).last().click();
	await expect(page.getByRole('main').getByText('Viewer', { exact: true })).toBeVisible();
});

test('SEC-AUTH-06: a page that was open for a while does not bring back an old address', async ({
	page,
	context,
}) => {
	const name = (on: Page) => on.getByRole('textbox', { name: 'Name', exact: true });
	const email = (on: Page) => on.getByLabel('Email', { exact: true });
	const save = (on: Page) => on.getByRole('button', { name: 'Save' }).click();
	await openConsole(page, `${ORIGINS.console}/realms/default/users`);
	await page.getByLabel('Find by email').fill('greta');
	await page.getByRole('link', { name: /Greta Moving/ }).click();
	const old = await email(page).inputValue();

	const other = await context.newPage();
	await other.goto(page.url());
	await started(other);
	await email(other).fill('greta.new@example.test');
	await save(other);
	await expect(other.getByText('Saved')).toBeVisible();

	await expect(email(page)).toHaveValue(old);
	await name(page).fill('Greta Renamed');
	await save(page);
	await expect(title(page, 'Greta Renamed')).toBeVisible();
	await expect(email(page)).toHaveValue('greta.new@example.test');
});

test('SEC-AUTH-11: the page of an administrator offers no way into their account', async ({
	page,
}) => {
	await openConsole(page, `${ORIGINS.console}/realms/system/users`);
	await page.getByRole('link', { name: /Petr Reader/ }).click();
	await expect(title(page, 'Petr Reader')).toBeVisible();
	await expect(page.getByLabel('New password')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Remove authenticator app' })).toHaveCount(0);
});

test('a person changes their own name and picture', async ({ page }) => {
	await openConsole(page, `${ORIGINS.console}/organizations`, 'nobody@example.test');
	await page.goto(`${ORIGINS.console}/settings`);
	await started(page);
	await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Nina N.');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Saved')).toBeVisible();
	await page.locator('input[type=file]').setInputFiles(picture());
	await expect(page.getByRole('button', { name: /Account menu/ }).locator('img')).toBeVisible();
	await checkAccessibility(page);
});
