// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { Button, SignOutIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';

const signedOut = z.object({ redirectTo: z.string() });

/** Ends the session here, then goes to the idp's own sign-out. */
export function SignOutButton() {
  const t = useTranslations('common');
  const signOut = useMutation({
    mutationFn: () => callBff('/auth/logout', signedOut, { method: 'POST', body: {} }),
    onSuccess: ({ redirectTo }) => {
      window.location.assign(redirectTo);
    },
  });
  return (
    <>
      <Button
        variant="outline"
        disabled={signOut.isPending || signOut.isSuccess}
        onClick={() => {
          signOut.mutate();
        }}
      >
        <SignOutIcon className="size-[18px]" />
        {t('signOut')}
      </Button>
      <Failure error={signOut.error} />
    </>
  );
}
