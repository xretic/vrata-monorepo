// SPDX-License-Identifier: Apache-2.0
'use client';

import type { ClientResponse } from '@vrata/contracts/admin';
import { ApplicationsIcon, Arch, Card } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { isConsoleClient } from '../../entities/client';
import {
	ApplicationFields,
	DraftProvider,
	SaveBar,
	useDraft,
} from '../../features/edit-application';
import { ClientSecret } from '../../features/rotate-secret';
import { AvatarField } from '../../features/change-avatar';
import { bffPath } from '../../shared/api/call-bff';
import { pictureHref } from '../../shared/lib/links';
import { CopyField } from '../../shared/ui/copy-field';
import { Trail } from '../../shared/ui/trail';
import { RequestExample } from './request-example';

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
			<Application avatar={client.avatar} {...rest} />
		</DraftProvider>
	);
}

function Application({
	realm,
	avatar,
	apiUrl,
	canWrite,
}: Omit<ApplicationPageProps, 'client'> & Pick<ClientResponse, 'avatar'>) {
	const pictureTitle = useTranslations('picture')('title');
	const t = useTranslations('application');
	const readOnlyText = useTranslations('common')('readOnly');
	const saved = useDraft((draft) => draft.saved);
	const isConsole = isConsoleClient(realm);
	return (
		<>
			<Trail realm={realm} section="applications" page={saved.name} />
			<div className="flex items-center gap-4">
				<Arch src={pictureHref(avatar)}>
					<ApplicationsIcon className="size-5" />
				</Arch>
				<div className="min-w-0">
					<h1>{saved.name}</h1>
					<p className="font-mono text-sm wrap-anywhere text-muted-foreground">
						{saved.clientId}
					</p>
				</div>
			</div>
			{isConsole ? (
				<p className="mt-6 max-w-[60ch]">{t('consoleText')}</p>
			) : (
				<div className="max-w-3xl">
					{!canWrite && <p className="mt-4">{readOnlyText}</p>}
					<div className="mt-6 flex flex-col gap-5">
						<Card title={t('connectTitle')} text={t('connectText')}>
							<div className="flex flex-col gap-5">
								<CopyField label={t('apiUrl')} value={apiUrl} />
								<CopyField label={t('clientId')} value={saved.clientId} />
							</div>
							<RequestExample apiUrl={apiUrl} clientId={saved.clientId} />
						</Card>
						<ClientSecret
							realm={realm}
							clientId={saved.clientId}
							appName={saved.name}
							readOnly={!canWrite}
						/>
						{canWrite && (
							<Card title={pictureTitle}>
								<AvatarField
									path={bffPath(realm, 'clients', saved.clientId, 'avatar')}
									hasPicture={avatar !== null}
								>
									<Arch size="lg" src={pictureHref(avatar)}>
										<ApplicationsIcon className="size-7" />
									</Arch>
								</AvatarField>
							</Card>
						)}
						<ApplicationFields readOnly={!canWrite} />
					</div>
					<SaveBar realm={realm} />
				</div>
			)}
		</>
	);
}
