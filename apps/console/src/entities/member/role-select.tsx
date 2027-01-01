// SPDX-License-Identifier: Apache-2.0
'use client';

import { MEMBER_ROLES, type MemberRole } from '@vrata/contracts/admin';
import { NativeSelect } from '@vrata/ui';
import { useTranslations } from 'use-intl';

export interface RoleSelectProps {
	/** Accessible name; says whose role it is. */
	readonly label: string;
	readonly value: MemberRole;
	readonly disabled?: boolean | undefined;
	readonly onChange: (role: MemberRole) => void;
	readonly className?: string | undefined;
}

export function RoleSelect({ label, value, disabled, onChange, className }: RoleSelectProps) {
	const t = useTranslations('roles');
	return (
		<NativeSelect
			bordered
			aria-label={label}
			value={value}
			disabled={disabled}
			className={className}
			onChange={(event) => {
				const role = MEMBER_ROLES.find((one) => one === event.target.value);
				if (role !== undefined) onChange(role);
			}}
		>
			{MEMBER_ROLES.map((role) => (
				<option key={role} value={role}>
					{t(`${role}.name`)}
				</option>
			))}
		</NativeSelect>
	);
}
