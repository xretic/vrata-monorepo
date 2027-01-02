// SPDX-License-Identifier: Apache-2.0
'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export interface CardProps {
	readonly title: ReactNode;
	readonly text?: ReactNode;
	/** At the end of the heading: a button or a state. */
	readonly action?: ReactNode;
	/** For lists and tables that reach the frame. */
	readonly flush?: boolean | undefined;
	readonly className?: string | undefined;
	readonly children?: ReactNode;
}

/** One subject of a page: its name, at most one short text, then what can be done about it. */
export function Card({ title, text, action, flush = false, className, children }: CardProps) {
	const id = useId();
	return (
		<section
			aria-labelledby={id}
			className={cn(
				'min-w-0 overflow-clip rounded-xl border border-border bg-background shadow-raised',
				className,
			)}
		>
			<div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 pt-5 sm:px-6">
				<div className="min-w-0 flex-1 basis-56">
					<h2 id={id}>{title}</h2>
					{text !== undefined && (
						<p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">{text}</p>
					)}
				</div>
				{action}
			</div>
			<div
				className={flush ? 'mt-4 border-t border-border' : 'px-5 pt-4 pb-5 sm:px-6 sm:pb-6'}
			>
				{children}
			</div>
		</section>
	);
}
