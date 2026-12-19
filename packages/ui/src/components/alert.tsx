// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const TONES: Record<AlertTone, string> = {
  info: 'border-info-border bg-info-subtle [&>svg]:text-info',
  success: 'border-success-border bg-success-subtle [&>svg]:text-success',
  warning: 'border-warning-border bg-warning-subtle [&>svg]:text-warning',
  danger: 'border-danger-border bg-danger-subtle [&>svg]:text-danger',
};

// 16px icons drawn for this package (no icon font, no external asset).
const ICONS: Record<AlertTone, ReactNode> = {
  info: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 7.25v3.5M8 5.25h.01" />
    </>
  ),
  success: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <path d="m5.5 8.25 1.75 1.75 3.25-3.5" />
    </>
  ),
  warning: (
    <>
      <path d="M7.13 2.5a1 1 0 0 1 1.74 0l5.5 9.75a1 1 0 0 1-.87 1.5h-11a1 1 0 0 1-.87-1.5Z" />
      <path d="M8 6.25v3M8 11.25h.01" />
    </>
  ),
  danger: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 4.75v3.75M8 11h.01" />
    </>
  ),
};

export type AlertProps = Omit<ComponentProps<'div'>, 'title' | 'role'> & {
  readonly tone?: AlertTone | undefined;
  readonly title?: ReactNode;
};

/**
 * A message box. Danger alerts use role="alert" so screen readers announce them at once;
 * the others use role="status", which waits until the reader is idle.
 */
export function Alert({ tone = 'info', title, className, children, ...props }: AlertProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'flex gap-3 rounded-ui border px-4 py-3 text-sm text-fg [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0',
        TONES[tone],
        className,
      )}
      {...props}
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {ICONS[tone]}
      </svg>
      <div className="flex min-w-0 flex-col gap-0.5">
        {title === undefined ? null : <p className="font-semibold">{title}</p>}
        {children === undefined ? null : <div>{children}</div>}
      </div>
    </div>
  );
}
