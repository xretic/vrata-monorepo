// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { ROLE_PERMISSIONS, roleUpdateRequest } from '@vrata/contracts/admin';
import { Button, ConfirmDialog, DeleteIcon, DoneIcon, Field, Input } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';
import { DEFAULT_COLOR, type Role } from '../../entities/role';
import { roleChangedResponse } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { branchOf } from './model/arrange';
import { NO_EDIT, requestOf, togglePermission, withEdit, type RoleEdit } from './model/role-edit';
import { RoleFailure } from './role-failure';

/** What the name alone does not say. */
const EXPLAINED = [
	'manage_applications',
	'manage_credentials',
	'manage_members',
	'manage_roles',
] as const;

export interface RoleFormProps {
	readonly realm: string;
	/** All of them: a role includes what is inside it. */
	readonly roles: readonly Role[];
	readonly role: Role;
	readonly canManage: boolean;
	/** What the person may put into a role: nobody gives a permission that they lack. */
	readonly givable: readonly string[];
	readonly onDeleted: () => void;
}

/** Name, colour and permissions of one role or group. Give it a key: it starts anew for another role. */
export function RoleForm({ realm, roles, role, canManage, givable, onDeleted }: RoleFormProps) {
	const t = useTranslations('roleEditor');
	const common = useTranslations('common');
	const router = useRouter();
	const id = useId();
	/** `over`: what the page showed when this was saved. As soon as it shows something newer, the edit is history. */
	const [draft, setDraft] = useState<{ readonly edit: RoleEdit; readonly over?: Role }>({
		edit: NO_EDIT,
	});
	const edit = draft.over === undefined || draft.over === role ? draft.edit : NO_EDIT;
	const { name, color, permissions } = withEdit(role, edit);
	const [asking, setAsking] = useState(false);
	const path = bffPath(realm, 'roles', role.id);
	const readOnly = !canManage || !role.below || role.isOwner;
	const input = roleUpdateRequest.safeParse(requestOf(edit));
	const save = useMutation({
		mutationFn: (body: object) => callBff(path, roleChangedResponse, { method: 'PUT', body }),
		onSuccess: () => {
			setDraft({ edit, over: role });
			router.refresh();
		},
	});
	const change = (next: RoleEdit) => {
		save.reset();
		setDraft({ edit: next });
	};
	const remove = useMutation({
		mutationFn: () => callBff(path, roleChangedResponse, { method: 'DELETE', body: {} }),
		onSuccess: () => {
			onDeleted();
			router.refresh();
		},
	});
	const inside = new Set(
		branchOf(roles, role.id)
			.filter((one) => one.id !== role.id)
			.flatMap((one) => one.permissions),
	);
	return (
		<form
			noValidate
			method="post"
			className="flex flex-col gap-5"
			onSubmit={(event) => {
				event.preventDefault();
				if (input.success) save.mutate(input.data);
			}}
		>
			{role.isOwner && <p className="text-muted-foreground">{t('ownerText')}</p>}
			{role.kind === 'group' && <p className="text-muted-foreground">{t('groupText')}</p>}
			{canManage && !role.below && !role.isOwner && <p>{t('tooHigh')}</p>}
			<div className="flex items-start gap-4">
				<div className="min-w-0 flex-1">
					<Field
						label={t('name')}
						error={name.trim() === '' ? t('nameMissing') : undefined}
					>
						{(control) => (
							<Input
								{...control}
								value={name}
								maxLength={50}
								readOnly={readOnly}
								autoComplete="off"
								onChange={(event) => {
									change({ ...edit, name: event.target.value });
								}}
							/>
						)}
					</Field>
				</div>
				{role.kind === 'role' && (
					<Field label={t('color')}>
						{(control) => (
							<input
								{...control}
								type="color"
								value={color ?? DEFAULT_COLOR}
								disabled={readOnly}
								className="h-11 w-14 cursor-pointer rounded-ui border border-input bg-background p-1 disabled:cursor-default disabled:opacity-45 pointer-fine:h-10"
								onChange={(event) => {
									change({ ...edit, color: event.target.value.toLowerCase() });
								}}
							/>
						)}
					</Field>
				)}
			</div>
			{role.kind === 'role' && (
				<fieldset className="min-w-0">
					<legend className="mb-1 text-sm font-medium">{t('permissions')}</legend>
					<ul className="divide-y divide-border">
						{ROLE_PERMISSIONS.map((permission) => {
							const own = role.isOwner || permissions.includes(permission);
							const included = inside.has(permission);
							const explained = EXPLAINED.find((one) => one === permission);
							const text =
								included && !own
									? t('included')
									: explained && t(`texts.${explained}`);
							return (
								<li key={permission} className="flex gap-3 py-2.5">
									<input
										type="checkbox"
										id={`${id}-${permission}`}
										aria-describedby={
											text === undefined
												? undefined
												: `${id}-${permission}-text`
										}
										className="mt-0.5 size-5 flex-none accent-primary"
										checked={own || included}
										disabled={
											readOnly ||
											(included && !own) ||
											(!own && !givable.includes(permission))
										}
										onChange={() => {
											change(togglePermission(role, edit, permission));
										}}
									/>
									<div className="min-w-0">
										<label
											htmlFor={`${id}-${permission}`}
											className="font-medium"
										>
											{t(`names.${permission}`)}
										</label>
										{text !== undefined && (
											<p
												id={`${id}-${permission}-text`}
												className="text-sm text-muted-foreground"
											>
												{text}
											</p>
										)}
									</div>
								</li>
							);
						})}
					</ul>
				</fieldset>
			)}
			<RoleFailure error={save.error ?? remove.error} conflict={t('nameTaken')} />
			{!readOnly && (
				<div className="flex flex-wrap items-center gap-2">
					<Button type="submit" disabled={save.isPending || !input.success}>
						<DoneIcon className="size-5" />
						{common('save')}
					</Button>
					<Button
						variant="outline"
						disabled={remove.isPending}
						onClick={() => {
							setAsking(true);
						}}
					>
						<DeleteIcon className="size-[18px]" />
						{t('delete')}
					</Button>
					<p role="status" className="font-medium text-primary">
						{save.isSuccess && common('saved')}
					</p>
				</div>
			)}
			<ConfirmDialog
				open={asking}
				onOpenChange={setAsking}
				title={t('deleteTitle', { name: role.name })}
				description={t('deleteText')}
				confirmLabel={t('delete')}
				cancelLabel={common('cancel')}
				onConfirm={() => {
					remove.mutate();
				}}
			/>
		</form>
	);
}
