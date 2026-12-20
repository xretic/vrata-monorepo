// SPDX-License-Identifier: Apache-2.0
'use client';

import { clientSecretResponse } from '@vrata/contracts/admin';
import { Button, ConfirmDialog, KeyIcon, RefreshIcon } from '@vrata/ui';
import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';
import { bffPath, callBff } from '../../../shared/api/call-bff';
import { CopyField } from '../../../shared/ui/copy-field';
import { Failure } from '../../../shared/ui/failure';

export interface ClientSecretProps {
  readonly realm: string;
  readonly clientId: string;
  readonly appName: string;
  readonly isPublic: boolean;
  readonly readOnly: boolean;
}

/**
 * Replaces the secret and shows the new one once. It lives in this component's state only: a
 * query or mutation cache would keep it after the page is gone (ADR-0020).
 */
export function ClientSecret({ realm, clientId, appName, isPublic, readOnly }: ClientSecretProps) {
  const t = useTranslations('secret');
  const cancel = useTranslations('common')('cancel');
  const id = useId();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [secret, setSecret] = useState<string>();

  const rotate = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const path = bffPath(realm, 'clients', clientId, 'secret');
      const answer = await callBff(path, clientSecretResponse, { method: 'POST', body: {} });
      setSecret(answer.clientSecret);
    } catch (failure) {
      setError(failure);
    }
    setBusy(false);
  };

  const content = () => {
    if (isPublic) return <p className="text-muted-foreground">{t('none')}</p>;
    if (secret !== undefined) {
      return (
        <>
          <p role="status" className="mb-3">
            {t('saveNow')}
          </p>
          <CopyField label={t('new')} value={secret} />
          <Button
            className="mt-4"
            onClick={() => {
              setSecret(undefined);
            }}
          >
            {t('done')}
          </Button>
        </>
      );
    }
    return (
      <>
        <p className="mb-3.5 text-muted-foreground">{t('hidden')}</p>
        {!readOnly && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              setAsking(true);
            }}
          >
            <RefreshIcon className="size-[18px]" />
            {t('create')}
          </Button>
        )}
        <Failure error={error} />
      </>
    );
  };

  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-1.5 flex items-center gap-2">
        <KeyIcon className="size-5 flex-none text-amber-strong" />
        {t('title')}
      </h2>
      {content()}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('askTitle', { app: appName })}
        description={t('askText')}
        confirmLabel={t('replace')}
        cancelLabel={cancel}
        onConfirm={() => void rotate()}
      />
    </section>
  );
}
