// SPDX-License-Identifier: Apache-2.0
'use client';

import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

const SLOTS = [0, 1, 2, 3, 4, 5] as const;
export const OTP_LENGTH = SLOTS.length;

export interface OtpInputProps extends Omit<
	ComponentProps<'input'>,
	'value' | 'onChange' | 'type' | 'className'
> {
	readonly value: string;
	/** Gets digits only, at most six: spaces from a pasted "123 456" are dropped. */
	readonly onValueChange: (code: string) => void;
}

/**
 * Six boxes drawn under one real input, so paste, autofill from an authenticator app and screen
 * readers work as with any text field.
 */
export function OtpInput({ value, onValueChange, ...props }: OtpInputProps) {
	const active = Math.min(value.length, OTP_LENGTH - 1);
	return (
		// A code reads from left to right in every language.
		<div dir="ltr" className="group relative">
			<div aria-hidden="true" className="grid grid-cols-6 gap-2">
				{SLOTS.map((slot) => (
					<div
						key={slot}
						className={cn(
							'flex h-15 items-center justify-center rounded-ui border border-input bg-background text-2xl font-medium tabular-nums transition-shadow duration-150 group-has-aria-invalid:border-destructive motion-reduce:transition-none',
							slot === active &&
								'group-focus-within:border-ring group-focus-within:ring-3 group-focus-within:ring-ring/25',
						)}
					>
						{value[slot] ?? ''}
					</div>
				))}
			</div>
			<input
				{...props}
				type="text"
				inputMode="numeric"
				autoComplete="one-time-code"
				value={value}
				onChange={(event) => {
					onValueChange(event.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH));
				}}
				className="absolute inset-0 size-full cursor-text opacity-0"
			/>
		</div>
	);
}
