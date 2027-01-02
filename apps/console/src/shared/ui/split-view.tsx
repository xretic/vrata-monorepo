// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button, cn } from '@vrata/ui';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';

export interface SplitViewProps {
	readonly label: string;
	readonly showLabel: string;
	readonly hideLabel: string;
	/** The address with nothing selected; there a phone shows the list at once. */
	readonly indexHref: string;
	/** Where the index is; a page inside shows its own. */
	readonly trail: ReactNode;
	readonly list: ReactNode;
	readonly children: ReactNode;
}

/** A list beside the chosen item. On a phone the list is behind a button. */
export function SplitView({
	label,
	showLabel,
	hideLabel,
	indexHref,
	trail,
	list,
	children,
}: SplitViewProps) {
	const pathname = usePathname();
	// Remembers where the list was opened, so following a link closes it.
	const [openAt, setOpenAt] = useState<string>();
	const atIndex = pathname === indexHref;
	const open = atIndex || openAt === pathname;
	return (
		<div className="flex flex-col lg:grid lg:min-h-[calc(100dvh-1.125rem)] lg:grid-cols-[19rem_minmax(0,1fr)]">
			<aside
				aria-label={label}
				className={cn('border-border bg-surface lg:block lg:border-e', !open && 'hidden')}
			>
				{/* The list stays in sight while the page beside it scrolls. */}
				<div className="p-4 sm:px-6 lg:sticky lg:top-0 lg:max-h-dvh lg:overflow-y-auto lg:px-4 lg:py-5">
					{/* On a phone the list comes first, so the trail goes above it. */}
					{atIndex && <div className="lg:hidden">{trail}</div>}
					{list}
				</div>
			</aside>
			<main
				className={cn(
					'min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-8',
					open && 'border-t border-border lg:border-t-0',
				)}
			>
				{!atIndex && (
					<Button
						variant="outline"
						className="mb-5 lg:hidden"
						aria-expanded={open}
						onClick={() => {
							setOpenAt(open ? undefined : pathname);
						}}
					>
						{open ? hideLabel : showLabel}
					</Button>
				)}
				{atIndex && <div className="max-lg:hidden">{trail}</div>}
				{children}
			</main>
		</div>
	);
}
