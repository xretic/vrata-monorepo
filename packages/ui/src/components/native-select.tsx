// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

export interface NativeSelectProps extends ComponentProps<'select'> {
	/** Accessible name, already translated. */
	readonly 'aria-label': string;
	readonly bordered?: boolean | undefined;
}

/** A system select: the best menu a phone has, and it needs no script. */
export function NativeSelect({ bordered = false, className, ...props }: NativeSelectProps) {
	return (
		<span className={cn('relative inline-flex max-w-full items-center', className)}>
			<select
				{...props}
				className={cn(
					'min-h-11 w-full appearance-none rounded-ui border bg-background ps-3 pe-9 transition-colors duration-150 hover:bg-surface pointer-fine:min-h-10 pointer-fine:text-[15px] motion-reduce:transition-none',
					// Without a frame, the arrow belongs right behind the word.
					bordered
						? 'border-input'
						: 'field-sizing-content border-transparent hover:bg-muted',
				)}
			/>
			<svg
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
				className="pointer-events-none absolute end-2.5 size-4"
			>
				<path d="M7 10l5 5 5-5" />
			</svg>
		</span>
	);
}
