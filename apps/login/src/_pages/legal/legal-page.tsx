// SPDX-License-Identifier: Apache-2.0
'use client';

import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';
import type { LegalDocument } from '../../shared/lib/legal';
import { LegalFooter } from '../../shared/ui/legal';

export interface LegalPageProps {
	readonly document: LegalDocument;
}

/** Only what the software does: whatever else an operator does with the data belongs on a page of their own. */
export function LegalPage({ document }: LegalPageProps) {
	const t = useTranslations('legal');
	return (
		<div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-4 px-5 pb-4 sm:px-8">
			<main className="flex flex-1 flex-col gap-8 py-10 md:py-16">
				<h1 className="text-[28px]/9 md:text-[32px]/10">{t(document)}</h1>
				{document === 'cookies' && <Cookies />}
				{document === 'privacy' && <Privacy />}
				{document === 'terms' && <Terms />}
			</main>
			<LegalFooter withNotice={false} />
		</div>
	);
}

function Part({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className="flex max-w-[65ch] flex-col gap-2">
			<h2>{title}</h2>
			{children}
		</section>
	);
}

/** Every cookie of the sign-in pages and the console (docs/architecture/routing-and-origins.md). */
const COOKIES = [
	['__Host-vrata-system-session', 'cookieSession', 12, 'hour'],
	['__Host-vrata-console', 'cookieSession', 12, 'hour'],
	['vrata-system-interaction', 'cookieSteps', 10, 'minute'],
	['vrata-system-resume', 'cookieSteps', 10, 'minute'],
	['__Host-vrata-console-sign-in', 'cookieSteps', 1, 'hour'],
	['__Host-vrata-locale', 'cookieLocale', 1, 'year'],
	['__Host-vrata-theme', 'cookieTheme', 1, 'year'],
	['__Host-vrata-cookie-notice', 'cookieNotice', 1, 'year'],
] as const;

function Cookies() {
	const t = useTranslations('legal');
	const format = useFormatter();
	return (
		<>
			<p className="max-w-[65ch]">{t('cookiesText')}</p>
			<table className="w-full text-start text-sm [&_:is(td,th)]:py-3 [&_:is(td,th)]:pe-4 [&_:is(td,th)]:text-start [&_:is(td,th)]:align-top [&_:is(td,th)]:font-normal">
				<thead className="text-muted-foreground max-sm:sr-only">
					<tr className="border-b border-border">
						<th scope="col">{t('cookieName')}</th>
						<th scope="col">{t('cookiePurpose')}</th>
						<th scope="col">{t('cookieTime')}</th>
					</tr>
				</thead>
				<tbody>
					{COOKIES.map(([name, purpose, amount, unit]) => (
						<tr
							key={name}
							className="border-b border-border max-sm:flex max-sm:flex-col"
						>
							<th scope="row" className="font-mono wrap-anywhere max-sm:pb-0!">
								{name}
							</th>
							<td className="max-sm:py-0!">{t(purpose)}</td>
							<td className="whitespace-nowrap text-muted-foreground max-sm:pt-0!">
								{format.number(amount, {
									style: 'unit',
									unit,
									unitDisplay: 'long',
								})}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</>
	);
}

function Privacy() {
	const t = useTranslations('legal');
	return (
		<>
			<p className="max-w-[65ch]">{t('privacyText')}</p>
			<Part title={t('dataTitle')}>
				<ul className="flex list-disc flex-col gap-2 ps-5">
					<li>{t('dataAccount')}</li>
					<li>{t('dataLog')}</li>
				</ul>
			</Part>
			<Part title={t('whyTitle')}>
				<p>{t('whyText')}</p>
			</Part>
			<Part title={t('shareTitle')}>
				<p>{t('shareText')}</p>
			</Part>
			<Part title={t('keepTitle')}>
				<p>{t('keepText')}</p>
			</Part>
			<Part title={t('rightsTitle')}>
				<p>{t('rightsText')}</p>
			</Part>
		</>
	);
}

function Terms() {
	const t = useTranslations('legal');
	return (
		<>
			<p className="max-w-[65ch]">{t('termsText')}</p>
			<Part title={t('accountTitle')}>
				<p>{t('accountText')}</p>
			</Part>
			<Part title={t('rulesTitle')}>
				<p>{t('rulesText')}</p>
			</Part>
			<Part title={t('usersTitle')}>
				<p>{t('usersText')}</p>
			</Part>
			<Part title={t('uptimeTitle')}>
				<p>{t('uptimeText')}</p>
			</Part>
			<Part title={t('endTitle')}>
				<p>{t('endText')}</p>
			</Part>
		</>
	);
}
