// SPDX-License-Identifier: Apache-2.0
'use client';

import * as AlertDialog from '@radix-ui/react-alert-dialog';
import type { ReactNode } from 'react';
import { DangerIcon } from '../icons.js';
import { buttonClasses } from './button.js';
import { IconTile } from './icon-tile.js';

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Names the object: "Disable alice@example.test?" */
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
  /** What changes, for example a "now" and "after" table. */
  readonly children?: ReactNode;
}

/** Asks before a dangerous action. Focus starts on "Cancel" (Radix AlertDialog). */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-background p-6">
          <IconTile icon={DangerIcon} tone="rose" />
          <AlertDialog.Title className="mt-3 wrap-anywhere">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-muted-foreground">
            {description}
          </AlertDialog.Description>
          {children}
          <div className="mt-6 flex flex-wrap gap-2">
            <AlertDialog.Action
              onClick={onConfirm}
              className={buttonClasses({ variant: 'destructive' })}
            >
              {confirmLabel}
            </AlertDialog.Action>
            <AlertDialog.Cancel className={buttonClasses({ variant: 'outline' })}>
              {cancelLabel}
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
