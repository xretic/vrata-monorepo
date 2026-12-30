// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

export interface FactsProps {
	readonly facts: readonly (readonly [label: string, value: ReactNode])[];
}

/** What is known about a thing: a label over its value, with a line between them. */
export function Facts({ facts }: FactsProps) {
	return (
		<dl className="min-w-0 divide-y divide-border border-y border-border">
			{facts.map(([label, value]) => (
				<div key={label} className="py-3">
					<dt className="text-sm text-muted-foreground">{label}</dt>
					<dd className="mt-0.5">{value}</dd>
				</div>
			))}
		</dl>
	);
}
