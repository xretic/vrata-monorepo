// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';
import type { Icon } from '../icons.js';
import { cn } from '../lib/cn.js';
import { TONES, type Tone } from './tone.js';

export interface BadgeProps {
  readonly tone?: Tone | undefined;
  readonly icon?: Icon | undefined;
  readonly children: ReactNode;
}

/** A short state in words: "Success", "Disabled". */
export function Badge({ tone = 'neutral', icon: Picture, children }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium',
        TONES[tone],
      )}
    >
      {Picture !== undefined && <Picture className="size-4 flex-none" />}
      {children}
    </span>
  );
}
