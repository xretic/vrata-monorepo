// SPDX-License-Identifier: Apache-2.0
'use client';

import {
  BackIcon,
  buttonClasses,
  IconTile,
  KeyIcon,
  SecureIcon,
  SignInIcon,
  SuccessIcon,
  type Icon,
  type Tone,
} from '@vrata/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import {
  CreateApplicationForm,
  type CreatedApplication,
  type NewApplication,
} from '../../features/create-application';
import { applicationHref, sectionHref } from '../../shared/lib/links';
import { CopyField } from '../../shared/ui/copy-field';
import { SignInPreview } from '../../widgets/sign-in-preview';

export interface NewApplicationPageProps {
  readonly realm: string;
}

export function NewApplicationPage({ realm }: NewApplicationPageProps) {
  const t = useTranslations('newApplication');
  const [created, setCreated] = useState<CreatedApplication>();
  return (
    <main className="mx-auto max-w-[1180px] px-5 py-8 lg:px-12 lg:py-10">
      {created === undefined ? (
        <>
          <Link
            href={sectionHref(realm, 'applications')}
            className={buttonClasses({ variant: 'link' })}
          >
            <BackIcon className="size-[18px]" />
            {t('back')}
          </Link>
          <h1 className="mt-3">{t('title')}</h1>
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
      {kind !== 'service' && (
        <div className="mt-3.5">
          <SignInPreview
            appName={name.trim() === '' ? t('untitled') : name.trim()}
            firstParty={ownApp}
          />
        </div>
      )}
      <ul className="mt-4.5 flex flex-col gap-3.5">
        <Fact icon={KeyIcon} tone="amber">
          {kind === 'public' ? t('noSecret') : t('withSecret')}
        </Fact>
        {kind === 'service' ? (
          <Fact icon={SignInIcon} tone="neutral">
            {t('noPage')}
          </Fact>
        ) : (
          <Fact icon={ownApp ? SignInIcon : SecureIcon} tone="blue">
            {ownApp ? t('straight') : t('consent')}
          </Fact>
        )}
      </ul>
    </section>
  );
}

interface FactProps {
  readonly icon: Icon;
  readonly tone: Tone;
  readonly children: string;
}

function Fact({ icon, tone, children }: FactProps) {
  return (
    <li className="flex gap-3">
      <IconTile icon={icon} tone={tone} size="sm" />
      <span className="min-w-0 pt-1">{children}</span>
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
      <IconTile icon={SuccessIcon} size="lg" />
      <h1
        ref={(heading) => {
          heading?.focus();
        }}
        tabIndex={-1}
        className="mt-4 outline-none"
      >
        {t('readyTitle', { app: client.name })}
      </h1>
      <p className="mt-3 mb-7">
        {clientSecret === undefined ? t('readyPublic') : t('readySecret')}
      </p>
      <div className="flex flex-col gap-5">
        <CopyField label={t('clientId')} value={client.clientId} />
        {clientSecret !== undefined && <CopyField label={t('secret')} value={clientSecret} />}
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
