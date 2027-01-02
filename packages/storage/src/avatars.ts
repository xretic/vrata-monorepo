// SPDX-License-Identifier: Apache-2.0
// Pictures of people, organizations and applications (ADR-0025). The database has the name of the file. It is
// random, so a picture can be read only by whoever was shown its address, and every new one has a new address.

import { randomToken } from '@vrata/crypto';
import { PICTURE_TYPES, readPicture, type PictureExtension } from './picture.js';
import type { ObjectStore } from './store.js';

const NAME = /^[\w-]{43}\.(webp|png|jpg)$/;
const REALM_ID = /^[0-9a-f-]{36}$/;

export const isAvatarName = (name: string): boolean => NAME.test(name);

export interface AvatarFile {
	readonly bytes: Uint8Array;
	readonly contentType: string;
}

export interface Avatars {
	/** Stores the picture and returns its name; undefined when it is not one that we take. */
	save(realmId: string, bytes: Uint8Array): Promise<string | undefined>;
	read(realmId: string, name: string): Promise<AvatarFile | undefined>;
	remove(realmId: string, name: string): Promise<void>;
}

function keyOf(realmId: string, name: string): string {
	if (!REALM_ID.test(realmId) || !isAvatarName(name))
		throw new TypeError('avatars: not a valid name');
	return `avatars/${realmId}/${name}`;
}

export function createAvatars(store: ObjectStore): Avatars {
	return {
		async save(realmId, bytes) {
			const picture = readPicture(bytes);
			if (picture === undefined) return undefined;
			const name = `${randomToken()}.${picture.extension}`;
			await store.put(keyOf(realmId, name), bytes, PICTURE_TYPES[picture.extension]);
			return name;
		},
		async read(realmId, name) {
			if (!isAvatarName(name)) return undefined;
			const bytes = await store.get(keyOf(realmId, name));
			if (bytes === undefined) return undefined;
			const extension = name.slice(name.indexOf('.') + 1) as PictureExtension;
			return { bytes, contentType: PICTURE_TYPES[extension] };
		},
		remove: (realmId, name) => store.delete(keyOf(realmId, name)),
	};
}
