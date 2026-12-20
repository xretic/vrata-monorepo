// SPDX-License-Identifier: Apache-2.0
'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StyleNonce, type Locale } from '@vrata/ui';
import { useState, type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import type { Messages } from '../shared/i18n/messages';

export interface ProvidersProps {
  readonly locale: Locale;
  readonly messages: Messages;
  /** Of this page's CSP, for the style element that dialogs add. */
  readonly nonce: string | undefined;
  readonly children: ReactNode;
}

export function Providers({ locale, messages, nonce, children }: ProvidersProps) {
  // One client per render tree: a shared one would leak data between requests on the server.
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <StyleNonce nonce={nonce} />
      {/* Audit times must mean the same to every administrator, so they are always in UTC. */}
      <IntlProvider locale={locale} messages={messages} timeZone="UTC">
        {children}
      </IntlProvider>
    </QueryClientProvider>
  );
}
