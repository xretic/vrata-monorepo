// SPDX-License-Identifier: Apache-2.0
// Confirming an address (B1.14). The link proves the mailbox; the password proves that the person
// is the one who registered (SEC-AUTH-12). Without it the owner of an address would confirm an
// account whose password a stranger chose, and share it from then on.

import { hashPassword, randomToken, verifyPassword } from '@vrata/crypto';
import type { RequestContext, VerifyEmailResult } from '@vrata/db';
import { MAX_PASSWORD_LENGTH, normalizePassword, passwordLength } from '@vrata/domain';

export interface EmailVerificationDeps {
	verify(
		realmId: string,
		token: string,
		checkPassword: (currentHash: string | undefined) => Promise<boolean>,
		request: RequestContext,
	): Promise<VerifyEmailResult>;
}

export interface EmailVerification {
	verify(input: {
		readonly realmId: string;
		readonly token: string;
		readonly password: string;
		readonly request: RequestContext;
	}): Promise<VerifyEmailResult>;
}

export async function createEmailVerification(
	deps: EmailVerificationDeps,
): Promise<EmailVerification> {
	const dummyHash = await hashPassword(randomToken());
	return {
		verify({ realmId, token, password, request }) {
			const normalized = normalizePassword(password);
			return deps.verify(
				realmId,
				token,
				async (currentHash) => {
					// SEC-AUTH-05: never hand argon2 more than the policy maximum.
					if (passwordLength(normalized) > MAX_PASSWORD_LENGTH) return false;
					const matches = await verifyPassword(currentHash ?? dummyHash, normalized);
					return currentHash !== undefined && matches;
				},
				request,
			);
		},
	};
}
