// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';
import type { Icon } from '../icons.js';
import { Arch } from './arch.js';
import type { Tone } from './tone.js';

export interface EmptyStateProps {
	readonly icon: Icon;
	readonly tone?: Tone | undefined;
	readonly title: string;
	readonly text?: ReactNode;
	/** The level of the title: 1 when nothing else is on the page. */
	readonly level?: 1 | 2 | undefined;
	/** The way on. */
	readonly children?: ReactNode;
}

/** Where there is nothing yet, or nothing chosen: what this place is for and the next step. */
export function EmptyState({
	icon: Picture,
	tone = 'green',
	title,
	text,
	level = 1,
	children,
}: EmptyStateProps) {
	const Title = level === 1 ? 'h1' : 'h2';
	return (
		<div className="mx-auto flex max-w-md flex-col items-center px-5 py-16 text-center">
			<Arch size="lg" tone={tone}>
				<Picture className="size-8" />
			</Arch>
			<Title className="mt-6">{title}</Title>
			{text !== undefined && (
				<p className="mt-2 wrap-anywhere text-muted-foreground">{text}</p>
			)}
			{children !== undefined && (
				<div className="mt-6 flex flex-wrap justify-center gap-2">{children}</div>
			)}
		</div>
	);
}
