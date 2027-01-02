// SPDX-License-Identifier: Apache-2.0
'use client';

import { NativeSelect } from '@vrata/ui';
import type { Role } from './model';

export interface RoleSelectProps {
	readonly label: string;
	/** Only those that the caller may give. */
	readonly roles: readonly Role[];
	readonly value: string;
	readonly onChange: (roleId: string) => void;
}

export function RoleSelect({ label, roles, value, onChange }: RoleSelectProps) {
	return (
		<NativeSelect
			bordered
			aria-label={label}
			value={value}
			className="w-full"
			onChange={(event) => {
				onChange(event.target.value);
			}}
		>
			{roles.map((role) => (
				<option key={role.id} value={role.id}>
					{role.name}
				</option>
			))}
		</NativeSelect>
	);
}
