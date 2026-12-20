// SPDX-License-Identifier: Apache-2.0
'use client';

import { useId, type ReactNode } from 'react';
import { AlertIcon } from '../icons.js';

/** Props that tie a control to its label, help text and error. Spread them on the control. */
export interface FieldControl {
  readonly id: string;
  readonly 'aria-invalid': true | undefined;
  readonly 'aria-describedby': string | undefined;
}

export interface FieldProps {
  readonly label: string;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly children: (control: FieldControl) => ReactNode;
}

/** Label, control, help text and error in one place, so a screen reader hears all of them. */
export function Field({ label, hint = '', error = '', children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const described = [hint && hintId, error && errorId].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children({
        id,
        'aria-invalid': error === '' ? undefined : true,
        'aria-describedby': described === '' ? undefined : described,
      })}
      {hint !== '' && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error !== '' && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

export interface FieldErrorProps {
  readonly id?: string | undefined;
  readonly children: ReactNode;
}

export function FieldError({ id, children }: FieldErrorProps) {
  return (
    <p id={id} role="alert" className="flex gap-1.5 text-sm text-destructive">
      <AlertIcon className="mt-[3px] size-4 flex-none" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}
