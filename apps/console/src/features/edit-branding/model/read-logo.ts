// SPDX-License-Identifier: Apache-2.0
import { brandLogo, MAX_LOGO_LENGTH } from '@vrata/contracts/branding';

export type LogoResult =
	| { readonly ok: true; readonly logo: string }
	| { readonly ok: false; readonly reason: 'logoTooLarge' | 'logoNotPicture' };

/** Turns the chosen file into what the contract stores. By its bytes, not by its name. */
export async function readLogo(file: Blob): Promise<LogoResult> {
	// Base64 has 4 characters for 3 bytes. Checked first, so a huge file is never read.
	if (file.size * 4 > MAX_LOGO_LENGTH * 3) return { ok: false, reason: 'logoTooLarge' };
	const bytes = new Uint8Array(await file.arrayBuffer());
	const data = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
	for (const type of ['png', 'jpeg', 'webp']) {
		const logo = `data:image/${type};base64,${data}`;
		if (logo.length > MAX_LOGO_LENGTH) return { ok: false, reason: 'logoTooLarge' };
		if (brandLogo.safeParse(logo).success) return { ok: true, logo };
	}
	return { ok: false, reason: 'logoNotPicture' };
}
