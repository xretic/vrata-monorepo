// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import type { Icon } from '../icons.js';
import { cn } from '../lib/cn.js';
import { IconTile } from './icon-tile.js';
import type { Tone } from './tone.js';

export interface ChoiceProps extends Omit<ComponentProps<'input'>, 'type' | 'className'> {
  readonly type: 'radio' | 'checkbox';
  readonly label: string;
  readonly description?: string | undefined;
  readonly icon?: Icon | undefined;
  readonly tone?: Tone | undefined;
}

/** A radio button in a frame, or a plain checkbox; the whole text is the target. */
export function Choice({ type, label, description, icon, tone, ...props }: ChoiceProps) {
  return (
    <label
      className={cn(
        'flex gap-3.5',
        type === 'radio' &&
          'rounded-[10px] border border-input px-4 py-3.5 hover:bg-surface has-checked:border-primary has-checked:bg-surface has-checked:inset-ring has-checked:inset-ring-primary',
      )}
    >
      <input {...props} type={type} className="mt-0.5 size-5 flex-none accent-primary" />
      <span className="flex-1">
        <span className="block font-medium">{label}</span>
        {description !== undefined && (
          <span className="block text-sm text-muted-foreground">{description}</span>
        )}
      </span>
      {icon !== undefined && <IconTile icon={icon} tone={tone} />}
    </label>
  );
}
