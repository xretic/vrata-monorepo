// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import type { Icon } from '../icons.js';
import { cn } from '../lib/cn.js';

export interface InputProps extends Omit<ComponentProps<'input'>, 'size'> {
	/** 48 px on the sign-in pages, 44 px elsewhere. */
	readonly size?: 'default' | 'lg' | undefined;
	/** Addresses, IDs and secrets. Also turns the spelling check off. */
	readonly mono?: boolean | undefined;
	/** At the start of the field; what it shows, the label says. */
	readonly icon?: Icon | undefined;
}

export function Input({
	size = 'default',
	mono = false,
	icon: Picture,
	className,
	...props
}: InputProps) {
	const input = (
		<input
			spellCheck={mono ? false : undefined}
			dir={mono ? 'ltr' : undefined}
			{...props}
			className={cn(
				'w-full min-w-0 rounded-ui border border-input bg-background px-3 aria-invalid:border-destructive aria-invalid:inset-ring aria-invalid:inset-ring-destructive',
				size === 'lg' ? 'min-h-12' : 'min-h-11',
				mono && 'font-mono text-sm',
				Picture !== undefined && 'ps-11',
				className,
			)}
		/>
	);
	if (Picture === undefined) return input;
	return (
		// The same direction as the field, so that the icon stays at its start.
		<span dir={mono ? 'ltr' : undefined} className="relative block">
			{input}
			<Picture className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
		</span>
	);
}
