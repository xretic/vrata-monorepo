// SPDX-License-Identifier: Apache-2.0

export interface LogoProps {
	/** The sign alone, where the name stands beside it already or does not fit. */
	readonly signOnly?: boolean | undefined;
}

/** The name with its sign: a gate standing ajar, with light behind it. */
export function Logo({ signOnly = false }: LogoProps) {
	return (
		<span className="inline-flex items-center gap-2.5 text-[17px] font-semibold tracking-[-0.02em]">
			<svg viewBox="0 0 24 24" aria-hidden="true" className="size-7 flex-none">
				<path className="fill-brass" d="M3 23V11a9 9 0 0 1 18 0v12z" />
				<path className="fill-primary" d="M3 23V11a9 9 0 0 1 7-8.78V20.4z" />
				<path className="fill-primary" d="M21 23V11a9 9 0 0 0-7-8.78V20.4z" />
			</svg>
			{!signOnly && 'Vrata'}
		</span>
	);
}
