// SPDX-License-Identifier: Apache-2.0
// A picture is a file in the object storage and its name in the database (ADR-0025). The file comes first and the
// old one goes last, so a name always has a file, whatever fails in between.

import type { AdminActor, AvatarOwner, AvatarResult } from '@vrata/db';
import type { Avatars } from '@vrata/storage';

type ChangeAvatarResult =
	| { readonly ok: true; readonly name: string | null }
	| {
			readonly ok: false;
			readonly reason: 'not_a_picture' | 'not_found' | 'system_realm' | 'forbidden';
	  };

export interface AvatarChangerDeps {
	readonly avatars: Avatars;
	readonly set: (
		realmId: string,
		owner: AvatarOwner,
		name: string | null,
		actor: AdminActor,
	) => Promise<AvatarResult>;
	/** A file stayed behind although nothing points to it any more. */
	readonly leftBehind: (error: unknown) => void;
}

export type ChangeAvatar = (
	realmId: string,
	owner: AvatarOwner,
	/** Null removes the picture. */
	picture: Uint8Array | null,
	actor: AdminActor,
) => Promise<ChangeAvatarResult>;

export function createAvatarChanger({ avatars, set, leftBehind }: AvatarChangerDeps): ChangeAvatar {
	const remove = async (realmId: string, name: string) => {
		try {
			await avatars.remove(realmId, name);
		} catch (error) {
			leftBehind(error);
		}
	};
	return async (realmId, owner, picture, actor) => {
		const name = picture === null ? null : await avatars.save(realmId, picture);
		if (name === undefined) return { ok: false, reason: 'not_a_picture' };
		let result: AvatarResult;
		try {
			result = await set(realmId, owner, name, actor);
		} catch (error) {
			// The connection can break after the database took the name. A file too many harms nobody, one that is
			// missing does, so it stays.
			if (name !== null) leftBehind(error);
			throw error;
		}
		const unused = result.ok ? result.replaced : name;
		if (unused !== null) await remove(realmId, unused);
		return result.ok ? { ok: true, name } : result;
	};
}
