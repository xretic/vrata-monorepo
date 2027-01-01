// SPDX-License-Identifier: Apache-2.0
'use client';

import { buttonClasses, DoneIcon } from '@vrata/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import {
	CreateApplicationForm,
	type CreatedApplication,
	type NewApplication,
} from '../../features/create-application';
import { applicationHref } from '../../shared/lib/links';
import { CopyField } from '../../shared/ui/copy-field';
import { Trail } from '../../shared/ui/trail';
import { SignInPreview } from '../../widgets/sign-in-preview';

export interface NewApplicationPageProps {
	readonly realm: string;
}

export function NewApplicationPage({ realm }: NewApplicationPageProps) {
	const t = useTranslations('newApplication');
	const [created, setCreated] = useState<CreatedApplication>();
	return (
		<main className="mx-auto max-w-[1180px] px-5 py-8 lg:px-12 lg:py-10">
			<Trail realm={realm} section="applications" page={t('title')} />
			{created === undefined ? (
				<>
					<h1>{t('title')}</h1>
					<CreateApplicationForm realm={realm} onCreated={setCreated}>
						{(draft) => <Outcome {...draft} />}
					</CreateApplicationForm>
				</>
			) : (
				<Ready realm={realm} created={created} />
			)}
		</main>
	);
}

function Outcome({ kind, name, ownApp }: Pick<NewApplication, 'kind' | 'name' | 'ownApp'>) {
	const t = useTranslations('newApplication');
	return (
		<section aria-live="polite" className="min-w-0">
			<h2>{t('result')}</h2>
			<div className="mt-3.5">
				<SignInPreview
					appName={name.trim() === '' ? t('untitled') : name.trim()}
					firstParty={ownApp}
				/>
			</div>
			<ul className="mt-4.5 flex flex-col gap-3.5">
				<Fact>{kind === 'public' ? t('noSecret') : t('withSecret')}</Fact>
				<Fact>{ownApp ? t('straight') : t('consent')}</Fact>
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
	created,
}: {
	readonly realm: string;
	readonly created: CreatedApplication;
}) {
	const t = useTranslations('newApplication');
	const { client, clientSecret } = created;
	return (
		<div className="mx-auto mt-[6vh] max-w-xl">
			<h1
				ref={(heading) => {
					heading?.focus();
				}}
				tabIndex={-1}
				className="outline-none"
			>
				{t('readyTitle', { app: client.name })}
			</h1>
			<p className="mt-3 mb-7">
				{clientSecret === undefined ? t('readyPublic') : t('readySecret')}
			</p>
			<div className="flex flex-col gap-5">
				<CopyField label={t('clientId')} value={client.clientId} />
				{clientSecret !== undefined && (
					<CopyField label={t('secret')} value={clientSecret} />
				)}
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
