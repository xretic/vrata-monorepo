// SPDX-License-Identifier: Apache-2.0
'use client';

import { useState } from 'react';
import { HideIcon, PasswordIcon, ShowIcon } from '../icons.js';
import { Input, type InputProps } from './input.js';

export interface PasswordInputProps extends Omit<InputProps, 'type' | 'autoComplete'> {
	readonly autoComplete: 'current-password' | 'new-password';
	/** What the eye does, for screen readers and as its tooltip: "Show" and "Hide", translated. */
	readonly showLabel: string;
	readonly hideLabel: string;
}

export function PasswordInput({ showLabel, hideLabel, ...props }: PasswordInputProps) {
	const [shown, setShown] = useState(false);
	const label = shown ? hideLabel : showLabel;
	const Picture = shown ? HideIcon : ShowIcon;
	return (
		<div className="relative">
			<Input
				{...props}
				icon={PasswordIcon}
				type={shown ? 'text' : 'password'}
				// Edge draws an eye of its own, which would stand beside ours.
				className="pe-12 [&::-ms-reveal]:hidden"
			/>
			<button
				type="button"
				aria-controls={props.id}
				aria-label={label}
				title={label}
				onClick={() => {
					setShown(!shown);
				}}
				className="absolute inset-y-0.5 end-0.5 grid w-11 place-items-center rounded-ui text-muted-foreground hover:bg-muted hover:text-foreground"
			>
				<Picture className="size-5" />
			</button>
		</div>
	);
}
