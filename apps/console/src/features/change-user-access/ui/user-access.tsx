// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { userCommandResponse } from '@vrata/contracts/admin';
import {
  Button,
  ConfirmDialog,
  DisableIcon,
  EnableIcon,
  FailureIcon,
  SignOutIcon,
  SuccessIcon,
} from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';
import type { UserDetails } from '../../../entities/user';
import { bffPath, callBff } from '../../../shared/api/call-bff';
import { Failure } from '../../../shared/ui/failure';

type Command = 'disable' | 'enable' | 'revoke-sessions';

export interface UserAccessProps {
  readonly realm: string;
  readonly user: UserDetails;
  readonly readOnly: boolean;
}

export function UserAccess({ realm, user, readOnly }: UserAccessProps) {
  const t = useTranslations('user');
  const cancel = useTranslations('common')('cancel');
  const id = useId();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const command = useMutation({
    mutationFn: (name: Command) =>
      callBff(bffPath(realm, 'users', user.id, name), userCommandResponse, {
        method: 'POST',
        body: {},
      }),
    onSuccess: async () => {
      router.refresh();
      await queryClient.invalidateQueries({ queryKey: ['users', realm] });
    },
  });
  const done = () => {
    if (!command.isSuccess) return '';
    const count = command.data.revoked;
    switch (command.variables) {
      case 'disable':
        return t('wasDisabled', { count });
      case 'enable':
        return t('wasEnabled');
      case 'revoke-sessions':
        return t('sessionsEnded', { count });
    }
  };
  const changes = [
    [t('signIn'), t('canSignIn'), t('cannotSignIn')],
    [t('sessions'), t('sessionsNow'), t('sessionsAfter')],
    [t('data'), t('kept'), t('kept')],
  ] as const;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="flex items-center gap-2">
        {user.status === 'active' ? (
          <SuccessIcon className="size-6 flex-none text-green-strong" />
        ) : (
          <FailureIcon className="size-6 flex-none text-rose-strong" />
        )}
        {user.status === 'active' ? t('active') : t('disabled')}
      </h2>
      {!readOnly && (
        <div className="mt-4 flex flex-wrap gap-2">
          {user.status === 'active' ? (
            <>
              <Button
                variant="outline"
                disabled={command.isPending}
                onClick={() => {
                  command.mutate('revoke-sessions');
                }}
              >
                <SignOutIcon className="size-[18px]" />
                {t('endSessions')}
              </Button>
              <Button
                variant="outline"
                disabled={command.isPending}
                onClick={() => {
                  setAsking(true);
                }}
              >
                <DisableIcon className="size-[18px]" />
                {t('disable')}
              </Button>
            </>
          ) : (
            <Button
              disabled={command.isPending}
              onClick={() => {
                command.mutate('enable');
              }}
            >
              <EnableIcon className="size-[18px]" />
              {t('enable')}
            </Button>
          )}
        </div>
      )}
      <p role="status" className="mt-3.5 font-medium text-primary">
        {done()}
      </p>
      <Failure error={command.error} />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('askTitle', { email: user.email })}
        description={t('askText')}
        confirmLabel={t('disable')}
        cancelLabel={cancel}
        onConfirm={() => {
          command.mutate('disable');
        }}
      >
        <table className="mt-5 w-full table-fixed text-left [&_td]:py-2.5 [&_td]:pr-3 [&_th]:py-2.5 [&_th]:pr-3 [&_th]:font-medium">
          <thead className="text-sm text-muted-foreground">
            <tr>
              <th scope="col">{t('change')}</th>
              <th scope="col">{t('now')}</th>
              <th scope="col">{t('after')}</th>
            </tr>
          </thead>
          <tbody className="[&_tr]:border-t [&_tr]:border-border [&_tr]:align-baseline">
            {changes.map(([label, now, after]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className="text-muted-foreground">{now}</td>
                <td className="font-semibold">{after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ConfirmDialog>
    </section>
  );
}
