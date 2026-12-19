// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

export type InputProps = ComponentProps<'input'>;

/**
 * A text field. Mark an invalid field with `aria-invalid` and point `aria-describedby` at its
 * error text: the red border comes from `aria-invalid`, so the visual and the screen reader
 * state cannot drift apart.
 */
export function Input({ className, type = 'text', ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        'block h-10 w-full min-w-0 rounded-ui border border-border bg-surface px-3 text-[15px] text-fg shadow-xs transition-[border-color,box-shadow] duration-150',
        'placeholder:text-fg-muted',
        'focus-visible:border-focus focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-focus)_25%,transparent)] focus-visible:outline-none',
        'aria-invalid:border-danger aria-invalid:focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-danger)_25%,transparent)]',
        'disabled:cursor-not-allowed disabled:bg-subtle disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
}
