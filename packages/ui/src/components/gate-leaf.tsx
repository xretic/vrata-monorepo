// SPDX-License-Identifier: Apache-2.0

/** How far the gate stands open: `shut` where nobody gets through, `return` on the way back to the app. */
export type GateOpening = 'shut' | 'enter' | 'code' | 'return';

export interface GateLeafProps {
	readonly open?: GateOpening | undefined;
}

/** The gate beside every sign-in step, with its two leaves and what lies behind them. Decoration only. */
export function GateLeaf({ open = 'enter' }: GateLeafProps) {
	return (
		<div aria-hidden="true" className="vrata-gate" data-open={open}>
			<div className="vrata-gate-floor" />
			<div className="vrata-gate-light" />
			<div className="vrata-gate-stones">
				<div className="vrata-gate-arch">
					<View />
					<div className="vrata-gate-leaf" data-side="left" />
					<div className="vrata-gate-leaf" data-side="right" />
				</div>
			</div>
		</div>
	);
}

/** Hills, and a path that leads on. */
function View() {
	return (
		<svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMax slice" className="vrata-gate-view">
			<defs>
				<linearGradient id="vrata-gate-sky" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" className="[stop-color:var(--vrata-gate-sky-high)]" />
					<stop offset=".7" className="[stop-color:var(--vrata-gate-sky)]" />
				</linearGradient>
			</defs>
			<path fill="url(#vrata-gate-sky)" d="M0 0h200v300H0z" />
			<circle className="fill-(--vrata-gate-sun)" cx="118" cy="150" r="21" />
			<path
				className="fill-(--vrata-gate-hill-far)"
				d="M0 190c30-22 52-26 82-10s52 2 74-12c18-11 30-8 44 0v132H0z"
			/>
			<path
				className="fill-(--vrata-gate-hill)"
				d="M0 214c38-14 70-8 104 6s66 4 96-10v90H0z"
			/>
			<path
				className="fill-(--vrata-gate-hill-near)"
				d="M0 250c44-18 78-12 112-2s60 2 88-8v60H0z"
			/>
			<path
				className="fill-(--vrata-gate-path)"
				d="M60 300c8-22 44-26 48-42 3-12-16-14-10-26 3-6 8-8 12-10-2 4-5 7-5 11 0 8 20 9 20 24 0 18-10 24-7 43z"
			/>
		</svg>
	);
}
