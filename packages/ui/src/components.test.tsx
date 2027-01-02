// SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { initialOf, initialsOf } from './components/avatar.js';
import {
	AddIcon,
	Arch,
	Avatar,
	Breadcrumb,
	BreadcrumbItem,
	breadcrumbLinkClasses,
	BreadcrumbPage,
	BreadcrumbSeparator,
	Button,
	buttonClasses,
	Card,
	EmptyState,
	Field,
	GateLeaf,
	Input,
	LocaleSwitcher,
	Logo,
	OtpInput,
	parseTheme,
	PasswordInput,
} from './index.js';

const noop = () => undefined;

describe('Button', () => {
	it('is type="button" unless told otherwise, so it never submits a form by accident', () => {
		expect(renderToStaticMarkup(<Button>Go</Button>)).toContain('type="button"');
		expect(renderToStaticMarkup(<Button type="submit">Go</Button>)).toContain('type="submit"');
	});

	it('appends a caller class to the variant classes', () => {
		expect(buttonClasses({ variant: 'outline', className: 'mt-4' }).endsWith('mt-4')).toBe(
			true,
		);
	});
});

describe('Field', () => {
	it('ties the help text and the error to the control', () => {
		const html = renderToStaticMarkup(
			<Field label="Name" hint="Shown to users" error="Enter a name.">
				{(control) => <Input {...control} />}
			</Field>,
		);
		const id = /<input[^>]* id="([^"]+)"/.exec(html)?.[1] ?? 'missing';
		expect(html).toContain(`for="${id}"`);
		expect(html).toContain(`aria-describedby="${id}-hint ${id}-error"`);
		expect(html).toContain('aria-invalid="true"');
		expect(html).toContain('role="alert"');
	});

	it('adds no ARIA state when there is nothing to say', () => {
		const html = renderToStaticMarkup(
			<Field label="Name">{(control) => <Input {...control} />}</Field>,
		);
		expect(html).not.toContain('aria-invalid=');
		expect(html).not.toContain('aria-describedby');
	});
});

describe('PasswordInput', () => {
	it('hides the password at first and keeps the autocomplete value for password managers', () => {
		const html = renderToStaticMarkup(
			<PasswordInput autoComplete="current-password" showLabel="Show" hideLabel="Hide" />,
		);
		expect(html).toContain('type="password"');
		expect(html).toContain('autoComplete="current-password"');
	});

	it('has an eye that says what it does, as it shows no text', () => {
		const html = renderToStaticMarkup(
			<PasswordInput autoComplete="current-password" showLabel="Show" hideLabel="Hide" />,
		);
		expect(html).toContain('aria-label="Show"');
		expect(html).toContain('title="Show"');
		expect(html).not.toContain('>Show<');
	});
});

describe('OtpInput', () => {
	it('is one real input with autofill; the boxes are hidden from screen readers', () => {
		const html = renderToStaticMarkup(
			<OtpInput aria-label="Code" value="482" onValueChange={noop} />,
		);
		expect(html.match(/<input/g)).toHaveLength(1);
		expect(html).toContain('autoComplete="one-time-code"');
		expect(html).toContain('aria-hidden="true"');
	});
});

describe('Avatar', () => {
	it('shows initials, hidden from screen readers', () => {
		expect(initialsOf('Alice Maria Novak')).toBe('AN');
		expect(initialsOf('alice@example.test')).toBe('A');
		expect(initialsOf('Žofie')).toBe('Ž');
		expect(initialsOf('')).toBe('');
		expect(initialOf('Alice Novak')).toBe('A');
		expect(initialOf('\u{1F6D2} Shop')).toBe('\u{1F6D2}');
		const html = renderToStaticMarkup(<Avatar name="Alice Novak" />);
		expect(html).toContain('aria-hidden="true"');
		expect(html).not.toContain('style=');
		expect(html).toContain('>AN<');
	});
});

describe('Breadcrumb', () => {
	it('is a named list that marks the open page and hides the separators', () => {
		const html = renderToStaticMarkup(
			<Breadcrumb label="Breadcrumb">
				<BreadcrumbItem>
					<a href="/users" className={breadcrumbLinkClasses}>
						Users
					</a>
				</BreadcrumbItem>
				<BreadcrumbSeparator />
				<BreadcrumbItem>
					<BreadcrumbPage>Alice</BreadcrumbPage>
				</BreadcrumbItem>
			</Breadcrumb>,
		);
		expect(html).toMatch(/^<nav aria-label="Breadcrumb"><ol/);
		expect(html).toMatch(/<a href="\/users" class="[^"]+">Users<\/a>/);
		expect(html).toMatch(/<li aria-hidden="true"/);
		expect(html).toMatch(/<span aria-current="page"[^>]*>Alice</);
	});
});

describe('GateLeaf', () => {
	it('SEC-WEB-01: uses no style attribute, which the CSP blocks', () => {
		const html = renderToStaticMarkup(<GateLeaf open="code" />);
		expect(html).toContain('data-open="code"');
		expect(html).toContain('aria-hidden="true"');
		expect(html).not.toContain('style=');
	});
});

describe('LocaleSwitcher', () => {
	it('names each language in itself', () => {
		const html = renderToStaticMarkup(<LocaleSwitcher current="uk" label="Language" />);
		expect(html).toContain('Українська');
		expect(html).toContain('aria-label="Language"');
	});
});

describe('parseTheme', () => {
	it('accepts only known themes', () => {
		expect(parseTheme('dark')).toBe('dark');
		expect(parseTheme('"><script>')).toBe('system');
		expect(parseTheme(undefined)).toBe('system');
	});
});

describe('Card', () => {
	it('is a region with the name of its heading', () => {
		const html = renderToStaticMarkup(
			<Card title="Client secret" text="Shown once.">
				body
			</Card>,
		);
		const id = /<h2 id="([^"]+)"/.exec(html)?.[1] ?? 'missing';
		expect(html).toContain(`<section aria-labelledby="${id}"`);
		expect(html).toContain('Shown once.');
	});

	it('has no empty paragraph when there is nothing to explain', () => {
		expect(renderToStaticMarkup(<Card title="Details">body</Card>)).not.toContain('<p');
	});
});

describe('EmptyState', () => {
	it('is the h1 of an empty page, and an h2 inside a page that has one', () => {
		const empty = <EmptyState icon={AddIcon} title="No applications yet" />;
		expect(renderToStaticMarkup(empty)).toMatch(/<h1[^>]*>No applications yet<\/h1>/);
		expect(
			renderToStaticMarkup(
				<EmptyState level={2} icon={AddIcon} title="No applications yet" />,
			),
		).toMatch(/<h2[^>]*>No applications yet<\/h2>/);
	});
});

describe('Arch and Logo', () => {
	it('are decoration: screen readers get the text beside them only', () => {
		expect(renderToStaticMarkup(<Arch>V</Arch>)).toContain('aria-hidden="true"');
		const logo = renderToStaticMarkup(<Logo />);
		expect(logo).toContain('<svg viewBox="0 0 24 24" aria-hidden="true"');
		expect(logo).toContain('Vrata');
		expect(renderToStaticMarkup(<Logo signOnly />)).not.toContain('Vrata');
	});
});
