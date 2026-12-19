// SPDX-License-Identifier: Apache-2.0
'use client';

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  type ToastTone,
} from '@vrata/ui';
import { useState } from 'react';

interface DemoToast {
  readonly id: number;
  readonly tone: ToastTone;
  readonly title: string;
  readonly text: string;
}

const SAMPLES: readonly Omit<DemoToast, 'id'>[] = [
  { tone: 'success', title: 'Client deleted', text: 'Pizza shop can no longer sign people in.' },
  { tone: 'neutral', title: 'Copied', text: 'The client ID is on your clipboard.' },
  { tone: 'danger', title: 'Could not save', text: 'Try again in a minute.' },
];

export function OverlayDemos() {
  const [toasts, setToasts] = useState<readonly DemoToast[]>([]);
  const [nextId, setNextId] = useState(0);

  function show(index: number) {
    const sample = SAMPLES[index % SAMPLES.length];
    if (!sample) return;
    setToasts((current) => [...current, { ...sample, id: nextId }]);
    setNextId((id) => id + 1);
  }

  return (
    <ToastProvider swipeDirection="right">
      <div className="flex flex-wrap gap-3">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="danger">Delete client…</Button>
          </DialogTrigger>
          <DialogContent closeLabel="Close">
            <DialogHeader>
              <DialogTitle>Delete the client “Pizza shop”?</DialogTitle>
              <DialogDescription>
                People will no longer be able to sign in to this application. Its tokens stop
                working at once. This cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button
                  variant="danger"
                  onClick={() => {
                    show(0);
                  }}
                >
                  Delete client
                </Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Button
          variant="secondary"
          onClick={() => {
            show(nextId);
          }}
        >
          Show a toast
        </Button>
      </div>

      {toasts.map((toast) => (
        <Toast
          key={toast.id}
          tone={toast.tone}
          onOpenChange={(open) => {
            if (!open) setToasts((current) => current.filter((item) => item.id !== toast.id));
          }}
        >
          <ToastTitle>{toast.title}</ToastTitle>
          <ToastDescription>{toast.text}</ToastDescription>
          <ToastClose label="Dismiss" />
        </Toast>
      ))}
      <ToastViewport label="Notifications ({hotkey})" />
    </ToastProvider>
  );
}
