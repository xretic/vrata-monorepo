// SPDX-License-Identifier: Apache-2.0
import type { InteractionDetails } from '@vrata/contracts/interaction';
import type { InteractionPrompt } from './interaction-page';

/** Which screen shows the step the idp asks for. A step we do not know cannot be continued. */
export function promptOf(details: InteractionDetails | undefined): InteractionPrompt {
  if (details === undefined) return 'expired';
  const { name, reasons } = details.prompt;
  if (name === 'login') return 'sign-in';
  if (name === 'consent') return 'consent';
  if (name === 'mfa') return reasons.includes('mfa_enrollment_required') ? 'authenticator' : 'code';
  return 'expired';
}

/**
 * What the app has after the user agrees: everything it asks for, not only what is new. The idp
 * lists as missing the OpenID scopes but not those of an API, and hiding one would mislead.
 */
export function scopesOf(details: InteractionDetails | undefined): readonly string[] {
  if (details === undefined) return [];
  const asked = (details.params.scope ?? '').split(' ').filter((scope) => scope !== '');
  return [...new Set([...asked, ...details.prompt.missingScopes])];
}
