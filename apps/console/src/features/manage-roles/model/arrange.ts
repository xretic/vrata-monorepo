// SPDX-License-Identifier: Apache-2.0
// Moving a role in the tree: what the list looks like afterwards. admin-api decides whether it may be so.

export interface Placed {
	readonly id: string;
	readonly parentId: string | null;
}
/** Where something goes, beside or into another role. */
export interface Spot {
	readonly id: string;
	readonly where: 'before' | 'after' | 'inside';
}

/** How many a role is inside of. */
export function depthOf(items: readonly Placed[], id: string): number {
	const parentId = items.find((item) => item.id === id)?.parentId ?? null;
	return parentId === null ? 0 : 1 + depthOf(items, parentId);
}

/** The role and everything inside it: one stretch of the list, which is in the order of the tree. */
export function branchOf<T extends Placed>(items: readonly T[], id: string): readonly T[] {
	const inside = new Set([id]);
	return items.filter((item) => {
		if (item.parentId !== null && inside.has(item.parentId)) inside.add(item.id);
		return inside.has(item.id);
	});
}

/** Undefined when nothing would change, or when a role would end up inside itself. */
export function move<T extends Placed>(
	items: readonly T[],
	id: string,
	spot: Spot,
): readonly T[] | undefined {
	const branch = branchOf(items, id);
	const target = items.find((item) => item.id === spot.id);
	if (target === undefined || branch.includes(target)) return undefined;
	const rest = items.filter((item) => !branch.includes(item));
	const parentId = spot.where === 'inside' ? target.id : target.parentId;
	const start = rest.indexOf(target);
	const at = spot.where === 'before' ? start : start + branchOf(rest, target.id).length;
	const moved = branch.map((item) => (item.id === id ? { ...item, parentId } : item));
	const result = [...rest.slice(0, at), ...moved, ...rest.slice(at)];
	const same = result.every(
		(item, index) => item.id === items[index]?.id && item.parentId === items[index].parentId,
	);
	return same ? undefined : result;
}

/** The most that admin-api takes. */
const LEVELS = 6;

/**
 * Whether it is worth asking admin-api, which decides: nothing goes above or into what stands as high as the person,
 * or the owner, and no branch gets too deep. It would answer with a conflict, as if somebody else had been faster.
 */
export function isFree(
	items: readonly (Placed & { readonly below: boolean; readonly isOwner: boolean })[],
	id: string,
	spot: Spot,
): boolean {
	const target = items.find((item) => item.id === spot.id);
	if (target === undefined) return false;
	if (spot.where !== 'after' && (target.isOwner || !target.below)) return false;
	const next = move(items, id, spot);
	return (
		next !== undefined && branchOf(next, id).every((item) => depthOf(next, item.id) < LEVELS)
	);
}

export type Step = 'up' | 'down' | 'in' | 'out';

/** The same with the keyboard: one step at a time. Undefined at the end of the way. */
export function stepTo(items: readonly Placed[], id: string, step: Step): Spot | undefined {
	const item = items.find((one) => one.id === id);
	if (item === undefined) return undefined;
	const siblings = items.filter(({ parentId }) => parentId === item.parentId);
	const index = siblings.indexOf(item);
	const previous = siblings[index - 1];
	const next = siblings[index + 1];
	const { parentId } = item;
	switch (step) {
		case 'up':
			if (previous !== undefined) return { id: previous.id, where: 'before' };
			return parentId === null ? undefined : { id: parentId, where: 'before' };
		case 'down':
			if (next !== undefined) return { id: next.id, where: 'after' };
			return parentId === null ? undefined : { id: parentId, where: 'after' };
		case 'in':
			return previous === undefined ? undefined : { id: previous.id, where: 'inside' };
		case 'out':
			return parentId === null ? undefined : { id: parentId, where: 'after' };
	}
}
