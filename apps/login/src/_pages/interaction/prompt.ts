// SPDX-License-Identifier: Apache-2.0
import type { InteractionDetails } from '@vrata/contracts/interaction';
import type { InteractionPrompt } from './interaction-page';

/** Which screen shows the step the idp asks for. A step we do not know cannot be continued. */
export function promptOf(details: InteractionDetails | undefined): InteractionPrompt {
	if (details === undefined) return 'expired';
	const { name, reasons } = details.prompt;
	if (name === 'login') return 'sign-in';
	if (name === 'mfa')
		return reasons.includes('mfa_enrollment_required') ? 'authenticator' : 'code';
	return 'expired';
}
