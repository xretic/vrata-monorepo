// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

export interface FactsProps {
	readonly facts: readonly (readonly [label: string, value: ReactNode])[];
}

/** What is known about a thing: a label beside its value, with a line between them. */
export function Facts({ facts }: FactsProps) {
	return (
		<dl className="min-w-0 divide-y divide-border">
			{facts.map(([label, value]) => (
				<div
					key={label}
					className="gap-x-6 py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]"
				>
					<dt className="text-muted-foreground">{label}</dt>
					<dd className="wrap-anywhere max-sm:mt-0.5">{value}</dd>
				</div>
			))}
		</dl>
	);
}
