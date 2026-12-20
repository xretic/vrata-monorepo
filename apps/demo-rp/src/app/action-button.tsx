// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button, RefreshIcon, SignOutIcon } from '@vrata/ui';
import { useState } from 'react';
import { z } from 'zod';

const answer = z.object({ redirectTo: z.string() });

export interface ActionButtonProps {
  readonly action: '/auth/refresh' | '/auth/logout';
  readonly label: string;
}

/** JSON from our own page, which no other site can send (the server checks `Origin`). */
export function ActionButton({ action, label }: ActionButtonProps) {
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const run = async () => {
    setState('busy');
    try {
      const response = await fetch(action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      window.location.assign(answer.parse(await response.json()).redirectTo);
    } catch {
      setState('failed');
    }
  };
  const Picture = action === '/auth/refresh' ? RefreshIcon : SignOutIcon;
  return (
    <Button variant="outline" disabled={state === 'busy'} onClick={() => void run()}>
      <Picture className="size-[18px]" />
      {state === 'failed' ? `${label}: try again` : label}
    </Button>
  );
}
