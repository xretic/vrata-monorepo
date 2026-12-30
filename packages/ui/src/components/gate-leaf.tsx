// SPDX-License-Identifier: Apache-2.0

/** How far the gate stands open: `enter` is nearly shut, `return` is wide open. */
export type GateOpening = 'enter' | 'code' | 'return';

export interface GateLeafProps {
	readonly open?: GateOpening | undefined;
}

/** The painted gate leaf beside every sign-in step. Decoration only. */
export function GateLeaf({ open = 'enter' }: GateLeafProps) {
	return <div aria-hidden="true" className="vrata-leaf" data-open={open} />;
}
