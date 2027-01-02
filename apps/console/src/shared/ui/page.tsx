// SPDX-License-Identifier: Apache-2.0
import { cn } from '@vrata/ui';
import type { ReactNode } from 'react';

const WIDTHS = { narrow: 'max-w-3xl', wide: 'max-w-6xl' } as const;

export interface PageProps {
	readonly width?: keyof typeof WIDTHS | undefined;
	readonly children: ReactNode;
}

/** A page without a list beside it. */
export function Page({ width = 'wide', children }: PageProps) {
	return (
		<main className={cn('mx-auto px-4 py-6 sm:px-6 lg:px-10 lg:py-8', WIDTHS[width])}>
			{children}
		</main>
	);
}
