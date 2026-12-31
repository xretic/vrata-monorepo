// SPDX-License-Identifier: Apache-2.0
'use client';

import type { ClientResponse } from '@vrata/contracts/admin';
import { useId } from 'react';
import { useTranslations } from 'use-intl';
import { isConsoleClient } from '../../entities/client';
import {
	ApplicationFields,
	DraftProvider,
	SaveBar,
	useDraft,
} from '../../features/edit-application';
import { ClientSecret } from '../../features/rotate-secret';
import { CopyField } from '../../shared/ui/copy-field';
import { Trail } from '../../shared/ui/trail';

export interface ApplicationPageProps {
	readonly realm: string;
	readonly client: ClientResponse;
	/** Where the server of the application sends its requests. */
	readonly apiUrl: string;
	readonly canWrite: boolean;
}

export function ApplicationPage({ client, ...rest }: ApplicationPageProps) {
	return (
		<DraftProvider key={client.clientId} client={client}>
			<Application {...rest} />
		</DraftProvider>
	);
}

function Application({ realm, apiUrl, canWrite }: Omit<ApplicationPageProps, 'client'>) {
	const t = useTranslations('application');
	const readOnlyText = useTranslations('common')('readOnly');
	const saved = useDraft((draft) => draft.saved);
	const id = useId();
	const isConsole = isConsoleClient(realm);
	return (
		<>
			<Trail realm={realm} section="applications" page={saved.name} />
			<div className="min-w-0">
				<h1>{saved.name}</h1>
				<p className="mt-1 font-mono text-sm wrap-anywhere text-muted-foreground">
					{saved.clientId}
				</p>
			</div>
			{isConsole ? (
				<p className="mt-6 max-w-[60ch]">{t('consoleText')}</p>
			) : (
				<>
					{!canWrite && <p className="mt-3">{readOnlyText}</p>}
					<div className="mt-9 grid items-start gap-12 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] xl:gap-16">
						<div className="flex min-w-0 flex-col gap-10">
							<ApplicationFields readOnly={!canWrite} />
						</div>
						<div className="flex min-w-0 flex-col gap-10">
							<section aria-labelledby={id} className="flex flex-col gap-5">
								<div>
									<h2 id={id}>{t('connectTitle')}</h2>
									<p className="mt-1 text-muted-foreground">{t('connectText')}</p>
								</div>
								<CopyField label={t('apiUrl')} value={apiUrl} />
								<CopyField label={t('clientId')} value={saved.clientId} />
							</section>
							<ClientSecret
								realm={realm}
								clientId={saved.clientId}
								appName={saved.name}
								readOnly={!canWrite}
							/>
						</div>
					</div>
					<SaveBar realm={realm} />
				</>
			)}
		</>
	);
}
