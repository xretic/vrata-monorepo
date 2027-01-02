// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { TONES, type Tone } from './tone.js';

const SIZES = { sm: 'h-9 w-8 text-sm', default: 'h-11 w-10 text-base', lg: 'h-20 w-18' } as const;

export interface ArchProps {
	readonly size?: keyof typeof SIZES | undefined;
	readonly tone?: Tone | undefined;
	/** Address of a picture on our own origin, instead of the letter. */
	readonly src?: string | undefined;
	/** A letter or an icon. Decoration: the text beside it says the same. */
	readonly children: ReactNode;
}

/** The shape of the gate. Organizations and empty places have it; people are round (Avatar). */
export function Arch({ size = 'default', tone = 'green', src, children }: ArchProps) {
	if (src !== undefined)
		return (
			<img
				src={src}
				alt=""
				className={cn(
					'flex-none rounded-t-full rounded-b-md bg-muted object-cover',
					SIZES[size],
				)}
			/>
		);
	return (
		<span
			aria-hidden="true"
			className={cn(
				'inline-flex flex-none items-center justify-center rounded-t-full rounded-b-md pt-1 font-semibold',
				SIZES[size],
				TONES[tone],
			)}
		>
			{children}
		</span>
	);
}
