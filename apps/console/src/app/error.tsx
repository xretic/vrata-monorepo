// SPDX-License-Identifier: Apache-2.0
'use client';

import { useRouter } from 'next/navigation';
import { startTransition } from 'react';
import { FailedPage } from '../_pages/message';

export default function ErrorPage({ reset }: { readonly reset: () => void }) {
  const router = useRouter();
  return (
    <FailedPage
      onRetry={() => {
        // Asks the server again, then leaves this page.
        startTransition(() => {
          router.refresh();
          reset();
        });
      }}
    />
  );
}
