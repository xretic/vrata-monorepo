// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button, LocaleSwitcher, rememberPreference } from '@vrata/ui';
import { createContext, use, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import {
	COOKIE_NOTICE_COOKIE,
	LEGAL_DOCUMENTS,
	legalLinks,
	type LegalDocument,
	type LegalLinks,
} from '../lib/legal';

interface Legal {
	readonly links: LegalLinks;
	readonly noticeOpen: boolean;
	readonly closeNotice: () => void;
}

const LegalContext = createContext<Legal>({
	links: legalLinks({ termsUrl: undefined, privacyUrl: undefined }),
	noticeOpen: false,
	closeNotice: () => undefined,
});

export interface LegalProviderProps {
	readonly links: LegalLinks;
	/** False once this browser has closed the notice. */
	readonly showNotice: boolean;
	readonly children: ReactNode;
}

export function LegalProvider({ links, showNotice, children }: LegalProviderProps) {
	const [noticeOpen, setNoticeOpen] = useState(showNotice);
	const legal = useMemo(
		() => ({
			links,
			noticeOpen,
			closeNotice: () => {
				rememberPreference(COOKIE_NOTICE_COOKIE, 'seen');
				setNoticeOpen(false);
			},
		}),
		[links, noticeOpen],
	);
	return <LegalContext value={legal}>{children}</LegalContext>;
}

export interface LegalLinkProps {
	readonly to: LegalDocument;
	readonly children: ReactNode;
}

/** In a new tab, so that a half-finished form stays as it is. */
export function LegalLink({ to, children }: LegalLinkProps) {
	const t = useTranslations('legal');
	return (
		<a
			href={use(LegalContext).links[to]}
			target="_blank"
			rel="noopener noreferrer"
			className="underline decoration-input underline-offset-3 hover:text-foreground hover:decoration-current"
		>
			{children}
			<span className="sr-only"> {t('newTab')}</span>
		</a>
	);
}

/**
 * Says what the cookies are for. There is nothing to agree to: all of them are needed for what the visitor
 * asked for, so the notice has one button and blocks nothing.
 */
function CookieNotice() {
	const t = useTranslations('legal');
	const { noticeOpen, closeNotice } = use(LegalContext);
	if (!noticeOpen) return null;
	return (
		<section
			aria-label={t('cookies')}
			className="sticky bottom-4 z-10 flex items-center gap-4 rounded-xl border border-border bg-background p-4 shadow-floating"
		>
			<p className="min-w-0 flex-1 text-sm">
				{t('bannerText')} <LegalLink to="cookies">{t('bannerMore')}</LegalLink>
			</p>
			<Button variant="outline" className="flex-none" onClick={closeNotice}>
				{t('bannerOk')}
			</Button>
		</section>
	);
}

export interface LegalFooterProps {
	/** The legal pages do without: whoever reads them is past the notice. */
	readonly withNotice?: boolean | undefined;
}

/** At the end of every page: the notice, the documents and the language. */
export function LegalFooter({ withNotice = true }: LegalFooterProps) {
	const t = useTranslations();
	return (
		<>
			{withNotice && <CookieNotice />}
			<footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-muted-foreground">
				<ul className="flex flex-wrap gap-x-5">
					{LEGAL_DOCUMENTS.map((name) => (
						<li key={name} className="flex min-h-9 items-center">
							<LegalLink to={name}>{t(`legal.${name}`)}</LegalLink>
						</li>
					))}
				</ul>
				<LocaleSwitcher current={useLocale()} label={t('common.language')} />
			</footer>
		</>
	);
}
