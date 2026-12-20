// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

export interface ChoiceProps extends Omit<ComponentProps<'input'>, 'type' | 'className'> {
  readonly type: 'radio' | 'checkbox';
  readonly label: string;
  readonly description?: string | undefined;
}

/** A radio button in a frame, or a plain checkbox; the whole text is the target. */
export function Choice({ type, label, description, ...props }: ChoiceProps) {
  return (
    <label
      className={cn(
        'flex gap-3.5',
        type === 'radio' &&
          'rounded-[10px] border border-input px-4 py-3.5 has-checked:border-primary has-checked:inset-ring has-checked:inset-ring-primary',
      )}
    >
      <input {...props} type={type} className="mt-0.5 size-5 flex-none accent-primary" />
      <span>
        <span className="block font-medium">{label}</span>
        {description !== undefined && (
          <span className="block text-sm text-muted-foreground">{description}</span>
        )}
      </span>
    </label>
  );
}
