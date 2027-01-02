// SPDX-License-Identifier: Apache-2.0
'use client';

import { Arch, buttonClasses, DoneIcon } from '@vrata/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { CreateApplicationForm, type CreatedApplication } from '../../features/create-application';
import { applicationHref } from '../../shared/lib/links';
import { CopyField } from '../../shared/ui/copy-field';
import { Page } from '../../shared/ui/page';
import { Trail } from '../../shared/ui/trail';

export interface NewApplicationPageProps {
	readonly realm: string;
	/** Where the server of the application sends its requests. */
	readonly apiUrl: string;
}

export function NewApplicationPage({ realm, apiUrl }: NewApplicationPageProps) {
	const t = useTranslations('newApplication');
	const [created, setCreated] = useState<CreatedApplication>();
	return (
		<Page>
			<Trail realm={realm} section="applications" page={t('title')} />
			{created === undefined ? (
				<>
					<h1>{t('title')}</h1>
					<div className="mt-6 grid items-start gap-x-12 gap-y-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
						<CreateApplicationForm realm={realm} onCreated={setCreated} />
						<HowItWorks />
					</div>
				</>
			) : (
				<Ready realm={realm} apiUrl={apiUrl} created={created} />
			)}
		</Page>
	);
}

function HowItWorks() {
	const t = useTranslations('newApplication');
	return (
		<section className="min-w-0">
			<h2>{t('result')}</h2>
			<ul className="mt-3.5 flex flex-col gap-3.5">
				<Fact>{t('ownForms')}</Fact>
				<Fact>{t('yourServer')}</Fact>
				<Fact>{t('withSecret')}</Fact>
			</ul>
		</section>
	);
}

interface FactProps {
	readonly children: string;
}

function Fact({ children }: FactProps) {
	return (
		<li className="flex gap-3">
			<DoneIcon className="mt-0.5 size-5 flex-none text-muted-foreground" />
			<span className="min-w-0">{children}</span>
		</li>
	);
}

function Ready({
	realm,
	apiUrl,
	created,
}: NewApplicationPageProps & { readonly created: CreatedApplication }) {
	const app = useTranslations('application');
	const t = useTranslations('newApplication');
	const { client, clientSecret } = created;
	return (
		<div className="mx-auto mt-[4vh] max-w-xl">
			<Arch size="lg">
				<DoneIcon className="size-8" />
			</Arch>
			<h1
				ref={(heading) => {
					heading?.focus();
				}}
				tabIndex={-1}
				className="mt-6 outline-none"
			>
				{t('readyTitle', { app: client.name })}
			</h1>
			<p className="mt-2 mb-7 text-muted-foreground">{t('readySecret')}</p>
			<div className="flex flex-col gap-5">
				<CopyField label={t('secret')} value={clientSecret} />
				<CopyField label={app('clientId')} value={client.clientId} />
				<CopyField label={app('apiUrl')} value={apiUrl} />
			</div>
			<Link
				href={applicationHref(realm, client.clientId)}
				className={buttonClasses({ className: 'mt-7' })}
			>
				{t('open')}
			</Link>
		</div>
	);
}
