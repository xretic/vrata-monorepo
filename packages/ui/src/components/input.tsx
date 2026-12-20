// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

export interface InputProps extends Omit<ComponentProps<'input'>, 'size'> {
  /** 48 px on the sign-in pages, 44 px elsewhere. */
  readonly size?: 'default' | 'lg' | undefined;
  /** Addresses, IDs and secrets. Also turns the spelling check off. */
  readonly mono?: boolean | undefined;
}

export function Input({ size = 'default', mono = false, className, ...props }: InputProps) {
  return (
    <input
      spellCheck={mono ? false : undefined}
      {...props}
      className={cn(
        'w-full min-w-0 rounded-ui border border-input bg-background px-3 aria-invalid:border-destructive aria-invalid:inset-ring aria-invalid:inset-ring-destructive',
        size === 'lg' ? 'min-h-12' : 'min-h-11',
        mono && 'font-mono text-sm',
        className,
      )}
    />
  );
}
