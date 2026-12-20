// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { clientResponse, clientUpdateRequest } from '@vrata/contracts/admin';
import { Button, DoneIcon, EditIcon, UndoIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import { bffPath, callBff } from '../../../shared/api/call-bff';
import { Failure } from '../../../shared/ui/failure';
import { useDraft } from '../model/draft-context';
import { isDirty } from '../model/draft-store';
import { canSave, draftProblems } from '../model/problems';

export interface SaveBarProps {
  readonly realm: string;
}

export function SaveBar({ realm }: SaveBarProps) {
  const t = useTranslations('application');
  const router = useRouter();
  const draft = useDraft((state) => state);
  const { saved } = draft;
  const save = useMutation({
    mutationFn: () =>
      callBff(bffPath(realm, 'clients', saved.clientId), clientResponse, {
        method: 'PUT',
        body: clientUpdateRequest.parse({
          name: draft.name,
          redirectUris: draft.uris.map(({ value }) => value),
          // Not editable here, so they go back as they came.
          postLogoutRedirectUris: saved.postLogoutRedirectUris,
          grantTypes: saved.grantTypes,
        }),
      }),
    onSuccess: (client) => {
      draft.commit(client);
      // The list beside the page shows the name too.
      router.refresh();
    },
  });
  return (
    <>
      <p role="status" className="mt-6 font-medium text-primary">
        {draft.justSaved ? t('saved') : ''}
      </p>
      {isDirty(draft) && (
        <div className="sticky bottom-0 mt-6 flex flex-wrap items-center gap-2 border-t border-border bg-background py-4">
          <div className="flex-1 basis-56">
            <span className="flex items-center gap-2">
              <EditIcon className="size-[18px] flex-none text-muted-foreground" />
              {t('unsaved')}
            </span>
            <Failure error={save.error} />
          </div>
          <Button
            variant="outline"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              draft.discard();
            }}
          >
            <UndoIcon className="size-[18px]" />
            {t('discard')}
          </Button>
          <Button
            disabled={save.isPending || !canSave(draftProblems(draft))}
            onClick={() => {
              save.mutate();
            }}
          >
            <DoneIcon className="size-5" />
            {t('save')}
          </Button>
        </div>
      )}
    </>
  );
}
