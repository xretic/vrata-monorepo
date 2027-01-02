// SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { legalConfig, loadConfigOrThrow } from '@vrata/config/login';
import type { LegalSettings } from '../shared/lib/legal';

/** What `pnpm --filter @vrata/login dev` shows: it runs without a configuration. */
const SAMPLE: LegalSettings = { termsUrl: undefined, privacyUrl: undefined };

let settings: LegalSettings | undefined;

export function getLegalSettings(): LegalSettings {
	const unconfigured = process.env['VRATA_PUBLIC_AUTH_URL'] === undefined;
	if (process.env.NODE_ENV === 'development' && unconfigured) return SAMPLE;
	return (settings ??= loadConfigOrThrow(legalConfig));
}
