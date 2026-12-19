// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BASE =
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-ui font-medium whitespace-nowrap select-none transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-fg shadow-xs hover:bg-primary-hover',
  secondary: 'border border-border bg-surface text-fg shadow-xs hover:bg-subtle',
  ghost: 'text-fg hover:bg-subtle',
  danger:
    'border border-border bg-surface text-danger shadow-xs hover:border-danger hover:bg-danger hover:text-white',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px]',
  md: 'h-9 px-4 text-sm',
  lg: 'h-11 px-5 text-[15px]',
};

export interface ButtonStyle {
  readonly variant?: ButtonVariant | undefined;
  readonly size?: ButtonSize | undefined;
  readonly fullWidth?: boolean | undefined;
  readonly className?: string | undefined;
}

/** The button look as a class string, for links that must look like buttons. */
export function buttonClasses({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className,
}: ButtonStyle = {}): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], fullWidth && 'w-full', className);
}

export type ButtonProps = Omit<ComponentProps<'button'>, 'className' | 'type'> &
  ButtonStyle & {
    /** "button" unless set, so a button never submits a form by accident. */
    readonly type?: 'button' | 'submit' | 'reset' | undefined;
  };

export function Button({
  variant,
  size,
  fullWidth,
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  const classes = buttonClasses({ variant, size, fullWidth, className });
  if (type === 'submit') {
    return <button type="submit" className={classes} {...props} />;
  }
  if (type === 'reset') {
    return <button type="reset" className={classes} {...props} />;
  }
  return <button type="button" className={classes} {...props} />;
}
