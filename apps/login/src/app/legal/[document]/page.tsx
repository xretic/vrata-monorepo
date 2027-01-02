// SPDX-License-Identifier: Apache-2.0
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LegalPage } from '../../../_pages/legal';
import { getLegalSettings } from '../../../server/legal';
import { getLocale, getTranslator } from '../../../shared/i18n/server';
import { LEGAL_DOCUMENTS, legalLinks } from '../../../shared/lib/legal';

async function find(params: PageProps<'/legal/[document]'>['params']) {
	const { document } = await params;
	return LEGAL_DOCUMENTS.find((name) => name === document);
}

export async function generateMetadata({
	params,
}: PageProps<'/legal/[document]'>): Promise<Metadata> {
	const document = await find(params);
	if (document === undefined) return {};
	return { title: `${getTranslator(await getLocale())(`legal.${document}`)} · Vrata` };
}

export default async function Page({ params }: PageProps<'/legal/[document]'>) {
	const document = await find(params);
	if (document === undefined) notFound();
	// Whoever has a page of their own has no second, different version here.
	if (legalLinks(getLegalSettings())[document] !== `/legal/${document}`) notFound();
	return <LegalPage document={document} />;
}
