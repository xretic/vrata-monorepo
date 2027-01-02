// SPDX-License-Identifier: Apache-2.0
'use client';

import { GateLeaf, type GateOpening } from '@vrata/ui';
import type { ReactNode } from 'react';
import { LegalFooter } from './legal';

export interface GateLayoutProps {
	readonly open?: GateOpening | undefined;
	readonly children: ReactNode;
}

/** The gate and the way past it. Every step of a sign-in is drawn inside this. */
export function GateLayout({ open, children }: GateLayoutProps) {
	return (
		<div className="flex min-h-dvh flex-col overflow-clip md:flex-row">
			<GateLeaf open={open} />
			<div className="flex min-w-0 flex-1 flex-col gap-4 px-5 pb-4 sm:px-8">
				<main className="mx-auto my-auto w-full max-w-100 pt-8 pb-10 md:pt-12">
					{children}
				</main>
				<LegalFooter />
			</div>
		</div>
	);
}
