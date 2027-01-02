// SPDX-License-Identifier: Apache-2.0

export const DEFAULT_COLOR = '#84908a';

/** The colour of a role. An attribute of the picture, because the CSP allows no inline styles (SEC-WEB-01). */
export function RoleDot({ color }: { readonly color: string | null }) {
	return (
		<svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 flex-none">
			<circle cx="6" cy="6" r="5" fill={color ?? DEFAULT_COLOR} />
		</svg>
	);
}
