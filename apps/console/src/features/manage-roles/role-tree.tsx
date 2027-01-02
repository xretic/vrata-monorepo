// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { cn, GroupIcon, MoveIcon, PasswordIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslations } from 'use-intl';
import { RoleDot, type Role } from '../../entities/role';
import { roleChangedResponse } from '../../shared/api/answers';
import { bffPath, callBff } from '../../shared/api/call-bff';
import { branchOf, depthOf, move, stepTo, type Spot, type Step } from './model/arrange';
import { RoleFailure } from './role-failure';

/** Tailwind needs whole class names. Six levels are the most that admin-api takes. */
const INDENT = ['ms-0', 'ms-6', 'ms-12', 'ms-18', 'ms-24', 'ms-30'] as const;
const indentOf = (depth: number) => INDENT[Math.min(depth, INDENT.length - 1)];
/** Near the edge of the window the page follows the pointer. */
const EDGE = 56;

export interface RoleTreeProps {
	readonly realm: string;
	readonly roles: readonly Role[];
	readonly selectedId: string | undefined;
	readonly onSelect: (roleId: string) => void;
	readonly canManage: boolean;
}

/** Roles from the strongest down. Drag one by its handle to where it should stand, or into another one. */
export function RoleTree({ realm, roles, selectedId, onSelect, canManage }: RoleTreeProps) {
	const t = useTranslations('roleEditor');
	const router = useRouter();
	const hintId = useId();
	const listRef = useRef<HTMLUListElement>(null);
	const [dragged, setDragged] = useState<string>();
	const [spot, setSpot] = useState<Spot>();
	/** Shown at once, until the server has sent its own list or refused. */
	const [draft, setDraft] = useState<{
		readonly of: readonly Role[];
		readonly items: readonly Role[];
	}>();
	const [announcement, setAnnouncement] = useState('');
	const items = draft?.of === roles ? draft.items : roles;

	const arrange = useMutation({
		mutationFn: ({ moved, next }: { moved: Role; next: readonly Role[] }) =>
			callBff(bffPath(realm, 'role-order'), roleChangedResponse, {
				method: 'PUT',
				body: {
					moved: moved.id,
					roles: next.map(({ id, parentId }) => ({ id, parentId })),
				},
			}),
		onSuccess: (_answer, { moved }) => {
			setAnnouncement(t('moved', { name: moved.name }));
			router.refresh();
		},
		onError: () => {
			setDraft(undefined);
		},
	});

	const put = (id: string, to: Spot | undefined) => {
		const moved = items.find((role) => role.id === id);
		const next = to === undefined ? undefined : move(items, id, to);
		if (moved === undefined || next === undefined || arrange.isPending) return;
		setDraft({ of: roles, items: next });
		arrange.mutate({ moved, next });
	};

	/** What a drop at this point of the screen would do. */
	const spotAt = (id: string, x: number, y: number): Spot | undefined => {
		const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-role]');
		if (row === null || row === undefined || listRef.current?.contains(row) !== true)
			return undefined;
		const target = items.find((role) => role.id === row.dataset['role']);
		if (target === undefined || branchOf(items, id).includes(target)) return undefined;
		const { top, height } = row.getBoundingClientRect();
		const part = (y - top) / height;
		const first = items.find((role) => role.parentId === target.id && role.id !== id);
		const wanted: Spot =
			part < 0.3
				? { id: target.id, where: 'before' }
				: part < 0.7
					? { id: target.id, where: 'inside' }
					: // Right below an open branch is its first place.
						first === undefined
						? { id: target.id, where: 'after' }
						: { id: first.id, where: 'before' };
		const fixed = target.isOwner || !target.below;
		return fixed && wanted.id === target.id && wanted.where !== 'after' ? undefined : wanted;
	};

	const drag = (role: Role) => ({
		onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
			if (event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			setDragged(role.id);
		},
		onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
			if (dragged !== role.id) return;
			if (event.clientY < EDGE) window.scrollBy(0, -12);
			else if (event.clientY > window.innerHeight - EDGE) window.scrollBy(0, 12);
			setSpot(spotAt(role.id, event.clientX, event.clientY));
		},
		onPointerUp: () => {
			if (dragged === role.id) put(role.id, spot);
			setDragged(undefined);
			setSpot(undefined);
		},
		onPointerCancel: () => {
			setDragged(undefined);
			setSpot(undefined);
		},
		onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
			if (event.key === 'Escape') {
				setDragged(undefined);
				setSpot(undefined);
				return;
			}
			const rtl = document.documentElement.dir === 'rtl';
			const steps: Readonly<Record<string, Step>> = {
				ArrowUp: 'up',
				ArrowDown: 'down',
				ArrowRight: rtl ? 'out' : 'in',
				ArrowLeft: rtl ? 'in' : 'out',
			};
			const step = steps[event.key];
			if (step === undefined) return;
			event.preventDefault();
			put(role.id, stepTo(items, role.id, step));
		},
	});
	const branch = dragged === undefined ? [] : branchOf(items, dragged).map(({ id }) => id);
	return (
		<div>
			{canManage && (
				<p id={hintId} className="mb-3 text-sm text-muted-foreground">
					{t('moveHint')}
				</p>
			)}
			<ul ref={listRef} aria-label={t('title')} className="flex flex-col gap-1">
				{items.map((role) => {
					const movable = canManage && role.below && !role.isOwner;
					const here = spot?.id === role.id ? spot.where : undefined;
					return (
						<li
							key={role.id}
							data-role={role.id}
							className={cn('relative', branch.includes(role.id) && 'opacity-45')}
						>
							<div
								className={cn(
									'flex min-h-11 items-center rounded-ui border transition-colors duration-150 motion-reduce:transition-none',
									indentOf(depthOf(items, role.id)),
									here === 'inside'
										? 'border-primary bg-green-soft'
										: role.id === selectedId
											? 'border-border bg-muted'
											: 'border-transparent hover:bg-muted',
								)}
							>
								{movable ? (
									<button
										type="button"
										aria-label={t('move', { name: role.name })}
										aria-describedby={hintId}
										className={cn(
											'grid min-h-11 w-9 flex-none touch-none place-items-center rounded-ui text-muted-foreground hover:text-foreground',
											dragged === role.id ? 'cursor-grabbing' : 'cursor-grab',
										)}
										{...drag(role)}
									>
										<MoveIcon className="size-5" />
									</button>
								) : (
									<span className="grid w-9 flex-none place-items-center text-muted-foreground">
										{canManage && <PasswordIcon className="size-4" />}
									</span>
								)}
								<button
									type="button"
									aria-current={role.id === selectedId ? 'true' : undefined}
									className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-ui pe-3 text-start"
									onClick={() => {
										onSelect(role.id);
									}}
								>
									{role.kind === 'group' ? (
										<GroupIcon className="size-[18px] flex-none text-muted-foreground" />
									) : (
										<RoleDot color={role.color} />
									)}
									<span
										className={cn(
											'min-w-0 flex-1 font-medium wrap-anywhere',
											role.kind === 'group' && 'text-muted-foreground',
										)}
									>
										{role.name}
									</span>
									{role.kind === 'role' && (
										<span className="text-sm text-muted-foreground tabular-nums">
											{role.members + role.users}
										</span>
									)}
								</button>
							</div>
							{(here === 'before' || here === 'after') && (
								<span
									className={cn(
										'pointer-events-none absolute end-0 start-0 h-0.5 rounded-full bg-primary',
										indentOf(depthOf(items, role.id)),
										here === 'before' ? '-top-[3px]' : '-bottom-[3px]',
									)}
								/>
							)}
						</li>
					);
				})}
			</ul>
			<p role="status" className="sr-only">
				{announcement}
			</p>
			<RoleFailure error={arrange.error} conflict={t('stale')} />
		</div>
	);
}
