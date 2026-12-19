// SPDX-License-Identifier: Apache-2.0
'use client';

import * as ToastPrimitive from '@radix-ui/react-toast';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

/**
 * Short notices ("Client saved") on Radix Toast: announced to screen readers, paused while
 * hovered or focused, F8 jumps to them. Wrap the app in ToastProvider once and render a
 * ToastViewport; the app keeps the list of open toasts in its own state.
 *
 * Never put a secret into a toast: it is announced and may stay on screen. A new client
 * secret is shown in a dialog with a copy button instead.
 */
export const ToastProvider = ToastPrimitive.Provider;

export type ToastViewportProps = ComponentProps<typeof ToastPrimitive.Viewport> & {
  /** Translated name of the region, with "{hotkey}" for the shortcut ("Notifications ({hotkey})"). */
  readonly label: string;
};

export function ToastViewport({ className, label, ...props }: ToastViewportProps) {
  return (
    <ToastPrimitive.Viewport
      label={label}
      className={cn(
        'fixed right-0 bottom-0 z-[60] m-0 flex w-full max-w-sm list-none flex-col gap-2 p-4 outline-none',
        className,
      )}
      {...props}
    />
  );
}

export type ToastTone = 'neutral' | 'success' | 'danger';

const TONES: Record<ToastTone, string> = {
  neutral: 'border-border',
  success: 'border-success-border',
  danger: 'border-danger-border',
};

const DOTS: Record<ToastTone, string> = {
  neutral: 'bg-fg-muted',
  success: 'bg-success',
  danger: 'bg-danger',
};

export type ToastProps = ComponentProps<typeof ToastPrimitive.Root> & {
  readonly tone?: ToastTone | undefined;
};

export function Toast({ className, tone = 'neutral', children, ...props }: ToastProps) {
  return (
    <ToastPrimitive.Root
      // Failures interrupt the screen reader; everything else waits politely.
      type={tone === 'danger' ? 'foreground' : 'background'}
      className={cn(
        'relative flex items-start gap-3 rounded-ui-lg border bg-surface py-3 pr-10 pl-4 text-sm text-fg shadow-[0_8px_24px_rgb(0_0_0/0.12)] motion-safe:animate-slide-in data-[state=closed]:hidden data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x)',
        TONES[tone],
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className={cn('mt-1.5 size-2 shrink-0 rounded-full', DOTS[tone])} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</div>
    </ToastPrimitive.Root>
  );
}

export function ToastTitle({ className, ...props }: ComponentProps<typeof ToastPrimitive.Title>) {
  return <ToastPrimitive.Title className={cn('font-semibold', className)} {...props} />;
}

export function ToastDescription({
  className,
  ...props
}: ComponentProps<typeof ToastPrimitive.Description>) {
  return <ToastPrimitive.Description className={cn('text-fg-muted', className)} {...props} />;
}

export type ToastCloseProps = ComponentProps<typeof ToastPrimitive.Close> & {
  /** Translated name of the × button ("Dismiss"). */
  readonly label: string;
};

export function ToastClose({ className, label, ...props }: ToastCloseProps) {
  return (
    <ToastPrimitive.Close
      aria-label={label}
      className={cn(
        'absolute top-2.5 right-2.5 grid size-6 cursor-pointer place-items-center rounded-ui text-fg-muted transition-colors hover:bg-subtle hover:text-fg',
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
        aria-hidden="true"
        className="size-3.5"
      >
        <path d="m4 4 8 8M12 4l-8 8" />
      </svg>
    </ToastPrimitive.Close>
  );
}
