// SPDX-License-Identifier: Apache-2.0
'use client';

import { useState } from 'react';
import { PasswordIcon } from '../icons.js';
import { Input, type InputProps } from './input.js';

export interface PasswordInputProps extends Omit<InputProps, 'type' | 'autoComplete'> {
  readonly autoComplete: 'current-password' | 'new-password';
  /** Translated button texts: "Show" and "Hide". */
  readonly showLabel: string;
  readonly hideLabel: string;
}

export function PasswordInput({ showLabel, hideLabel, ...props }: PasswordInputProps) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input {...props} icon={PasswordIcon} type={shown ? 'text' : 'password'} className="pr-32" />
      <button
        type="button"
        aria-controls={props.id}
        onClick={() => {
          setShown(!shown);
        }}
        className="absolute inset-y-0.5 right-0.5 rounded-ui px-3 font-medium text-muted-foreground hover:bg-muted"
      >
        {shown ? hideLabel : showLabel}
      </button>
    </div>
  );
}
