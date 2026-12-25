// SPDX-License-Identifier: Apache-2.0
import type { WeakPassword } from '@vrata/contracts/interaction';
import { z } from 'zod';
import { MAX_PASSWORD_LENGTH, passwordLength } from './password-length';

/**
 * Checks the length before the request, to save the user a round trip. The server runs the full
 * policy (SEC-AUTH-02); issue messages are its reason codes.
 */
export function newPasswordSchema(minLength: number) {
	return z.string().superRefine((password, ctx) => {
		const length = passwordLength(password);
		const reason: WeakPassword['reason'] | undefined =
			length < minLength
				? 'too_short'
				: length > MAX_PASSWORD_LENGTH
					? 'too_long'
					: undefined;
		if (reason !== undefined) ctx.addIssue({ code: 'custom', message: reason });
	});
}

export function weakReason(message: string | undefined): WeakPassword['reason'] | undefined {
	return message === 'too_short' || message === 'too_long' ? message : undefined;
}
