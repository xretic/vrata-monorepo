// SPDX-License-Identifier: Apache-2.0
'use client';

import type { ClientResponse } from '@vrata/contracts/admin';
import { createContext, use, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { createDraftStore, type DraftState, type DraftStore } from './draft-store';

const DraftContext = createContext<DraftStore | null>(null);

export interface DraftProviderProps {
  readonly client: ClientResponse;
  readonly children: ReactNode;
}

/** Give it `key={clientId}`: another application starts with its own draft. */
export function DraftProvider({ client, children }: DraftProviderProps) {
  const [store] = useState(() => createDraftStore(client));
  return <DraftContext value={store}>{children}</DraftContext>;
}

export function useDraft<T>(select: (state: DraftState) => T): T {
  const store = use(DraftContext);
  if (store === null) throw new Error('useDraft needs a DraftProvider');
  return useStore(store, select);
}
