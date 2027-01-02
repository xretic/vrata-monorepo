// SPDX-License-Identifier: Apache-2.0
'use client';

import { useId } from 'react';
import type { Role } from './model';
import { RoleDot } from './role-dot';

export interface RoleChecksProps {
	/** Accessible name: whose roles they are. */
	readonly label: string;
	readonly roles: readonly Role[];
	readonly value: readonly string[];
	/** The owner's role is not for the users of a site. */
	readonly withOwner: boolean;
	readonly onChange: (value: readonly string[]) => void;
}

/** One box per role. Those that the caller may neither give nor take stay as they are. */
export function RoleChecks({ label, roles, value, withOwner, onChange }: RoleChecksProps) {
	const id = useId();
	const offered = roles.filter((role) => role.kind === 'role' && (withOwner || !role.isOwner));
	return (
		<ul aria-label={label} className="flex flex-col">
			{offered.map((role) => {
				const checked = value.includes(role.id);
				return (
					<li key={role.id} className="flex min-h-10 items-center gap-3">
						<input
							type="checkbox"
							id={`${id}-${role.id}`}
							className="size-5 flex-none accent-primary"
							checked={checked}
							disabled={checked ? !role.below : !role.grantable}
							onChange={() => {
								onChange(
									checked
										? value.filter((one) => one !== role.id)
										: [...value, role.id],
								);
							}}
						/>
						<label
							htmlFor={`${id}-${role.id}`}
							className="flex min-w-0 flex-1 items-center gap-2 py-2"
						>
							<RoleDot color={role.color} />
							<span className="min-w-0 wrap-anywhere">{role.name}</span>
						</label>
					</li>
				);
			})}
		</ul>
	);
}
