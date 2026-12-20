// SPDX-License-Identifier: Apache-2.0
import type { Icon } from '../icons.js';
import { cn } from '../lib/cn.js';
import { TONES, type Tone } from './tone.js';

const SIZES = {
  sm: 'size-8 rounded-lg [&>svg]:size-4',
  default: 'size-10 rounded-[10px] [&>svg]:size-5',
  lg: 'size-14 rounded-2xl [&>svg]:size-7',
} as const;

export interface IconTileProps {
  readonly icon: Icon;
  readonly tone?: Tone | undefined;
  readonly size?: keyof typeof SIZES | undefined;
}

/** An icon on a soft square. Decoration: the text beside it carries the meaning. */
export function IconTile({ icon: Picture, tone = 'green', size = 'default' }: IconTileProps) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex flex-none items-center justify-center', SIZES[size], TONES[tone])}
    >
      <Picture />
    </span>
  );
}
