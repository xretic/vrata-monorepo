// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

export type LabelProps = ComponentProps<'label'>;

/** A form label. Always connect it with `htmlFor` to the field's `id`. */
export function Label({ className, ...props }: LabelProps) {
  return (
    // The caller passes htmlFor or wraps the control; a Label is never used without one.
    <label className={cn('block text-sm font-medium text-fg', className)} {...props} />
  );
}

export type FieldHintProps = ComponentProps<'p'> & {
  readonly tone?: 'muted' | 'danger' | undefined;
};

/** Help or error text under a field; give it an `id` for the field's `aria-describedby`. */
export function FieldHint({ className, tone = 'muted', ...props }: FieldHintProps) {
  return (
    <p
      className={cn('text-[13px]', tone === 'danger' ? 'text-danger' : 'text-fg-muted', className)}
      {...props}
    />
  );
}
