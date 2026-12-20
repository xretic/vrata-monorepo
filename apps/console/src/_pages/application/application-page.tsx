// SPDX-License-Identifier: Apache-2.0
'use client';

import type { ClientResponse } from '@vrata/contracts/admin';
import { useTranslations } from 'use-intl';
import { clientKind, ClientPicture } from '../../entities/client';
import { CheckRedirectUri } from '../../features/check-redirect-uri';
import {
  DraftProvider,
  NameField,
  SaveBar,
  UriList,
  useDraft,
} from '../../features/edit-application';
import { ClientSecret } from '../../features/rotate-secret';
import { Trail } from '../../shared/ui/trail';
import { SignInPreview } from '../../widgets/sign-in-preview';

export interface ApplicationPageProps {
  readonly realm: string;
  readonly client: ClientResponse;
  readonly canWrite: boolean;
}

export function ApplicationPage({ realm, client, canWrite }: ApplicationPageProps) {
  return (
    <DraftProvider key={client.clientId} client={client}>
      <Editor realm={realm} canWrite={canWrite} />
    </DraftProvider>
  );
}

function Editor({ realm, canWrite }: Pick<ApplicationPageProps, 'realm' | 'canWrite'>) {
  const t = useTranslations('application');
  const readOnlyText = useTranslations('common')('readOnly');
  const { saved, name, uris, addUri } = useDraft((draft) => draft);
  const kind = clientKind(saved);
  return (
    <>
      <Trail realm={realm} section="applications" page={saved.name} />
      <div className="flex items-center gap-4">
        <ClientPicture kind={kind} size="lg" />
        <div className="min-w-0">
          <h1>{saved.name}</h1>
          <p className="mt-1 text-muted-foreground">
            <span className="font-mono text-sm wrap-anywhere">{saved.clientId}</span>,{' '}
            {t(`kinds.${kind}`)}
          </p>
        </div>
      </div>
      {!canWrite && <p className="mt-3">{readOnlyText}</p>}
      <div className="mt-9 grid items-start gap-12 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] xl:gap-16">
        <div className="flex min-w-0 flex-col gap-12">
          {kind === 'service' ? (
            <section>
              <h2>{t('serviceTitle')}</h2>
              <p className="mt-2 max-w-[52ch] text-muted-foreground">{t('serviceText')}</p>
            </section>
          ) : (
            <>
              <CheckRedirectUri
                saved={uris.map(({ value }) => value)}
                onAdd={canWrite ? addUri : undefined}
              />
              <UriList readOnly={!canWrite} />
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-10">
          <div>
            <NameField readOnly={!canWrite} />
            {kind !== 'service' && (
              <>
                <p className="mt-3.5 mb-2.5 text-sm text-muted-foreground">{t('preview')}</p>
                <SignInPreview
                  appName={name.trim() === '' ? saved.name : name.trim()}
                  firstParty={saved.firstParty}
                />
                <p className="mt-2.5 text-sm text-muted-foreground">
                  {saved.firstParty ? t('firstParty') : t('thirdParty')}
                </p>
              </>
            )}
          </div>
          <ClientSecret
            realm={realm}
            clientId={saved.clientId}
            appName={saved.name}
            isPublic={kind === 'public'}
            readOnly={!canWrite}
          />
        </div>
      </div>
      <SaveBar realm={realm} />
    </>
  );
}
