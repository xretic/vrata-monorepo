// SPDX-License-Identifier: Apache-2.0

const PREVIEW_SCREENS = [
	'sign-in',
	'code',
	'authenticator',
	'consent',
	'expired',
	'reset-password',
	'verify-email',
	'dead-link',
	'logout',
] as const;
export type PreviewScreen = (typeof PREVIEW_SCREENS)[number];

export function parsePreviewScreen(value: string): PreviewScreen | undefined {
	return PREVIEW_SCREENS.find((screen) => screen === value);
}
