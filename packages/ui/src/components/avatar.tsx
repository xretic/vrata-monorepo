// SPDX-License-Identifier: Apache-2.0
import { cn } from '../lib/cn.js';

/** One or two letters: "Alice Novak" is AN, "alice@example.test" is A. */
export function initialsOf(name: string): string {
	const words = name.split('@', 1)[0]?.trim().split(/\s+/) ?? [];
	const ends = words.length > 1 ? [words[0], words.at(-1)] : words;
	return ends.map((word) => /^./u.exec(word ?? '')?.[0].toUpperCase() ?? '').join('');
}

/** One letter, or whatever a name starts with: `slice` would cut an emoji in half. */
export const initialOf = (name: string): string => Array.from(initialsOf(name))[0] ?? '';

const SIZES = { sm: 'size-8 text-xs', default: 'size-10 text-sm', lg: 'size-14 text-xl' } as const;

export interface AvatarProps {
	readonly name: string;
	readonly size?: keyof typeof SIZES | undefined;
	/** Address of their picture, on our own origin. Without one their initials stand there. */
	readonly src?: string | undefined;
	/** "primary" is the person who is signed in. */
	readonly tone?: 'neutral' | 'primary' | undefined;
}

/** A person: their picture or their initials. Decoration: the name stands beside it. */
export function Avatar({ name, src, size = 'default', tone = 'neutral' }: AvatarProps) {
	if (src !== undefined)
		return (
			<img
				src={src}
				alt=""
				className={cn('flex-none rounded-full bg-muted object-cover', SIZES[size])}
			/>
		);
	return (
		<span
			aria-hidden="true"
			className={cn(
				'inline-flex flex-none items-center justify-center rounded-full font-semibold',
				SIZES[size],
				tone === 'primary'
					? 'bg-primary text-primary-foreground'
					: 'bg-muted text-muted-foreground',
			)}
		>
			{initialsOf(name)}
		</span>
	);
}
