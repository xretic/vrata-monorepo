// SPDX-License-Identifier: Apache-2.0
// One-time e-mail tokens (SEC-AUTH-06, ADR-0017 §4). The worker mints them while sending the
// mail; the idp redeems them. Only SHA-256 of a token is stored; the raw token exists only in
// the worker's memory and in the e-mail.

import { randomToken, safeEqual, sha256 } from '@vrata/crypto';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { emailTokens, users } from '../schema/index.js';
import type { Database } from './audit.js';

export type EmailTokenPurpose = 'verify_email' | 'reset_password';

/** SEC-AUTH-06: 24 h for verification, 30 min for password reset. */
export const EMAIL_TOKEN_TTL_MS: Readonly<Record<EmailTokenPurpose, number>> = Object.freeze({
	verify_email: 24 * 60 * 60 * 1000,
	reset_password: 30 * 60 * 1000,
});

/** randomToken() of 32 bytes is 43 base64url characters. */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

/** The address as a token keeps it, to compare only. */
const addressHash = (email: string) => sha256(email.toLowerCase());

/**
 * Mints a token for a user and returns the raw value for the e-mail. In one transaction it
 * deletes the user's older tokens of the same purpose, so only the newest link works. The lock is
 * for two workers that mint for one user at once: neither would see, and delete, the other's row.
 * The new one comes first, because its foreign key asks for the user: see `redeemEmailToken` for the order.
 *
 * `email` is where the mail goes. The token works only while that is the address of the user: it can change between
 * the moment the worker looked it up and this one, and then nothing else would stop the link (SEC-AUTH-06).
 */
export async function mintEmailToken(
	db: Database,
	realmId: string,
	{ userId, email }: { readonly userId: string; readonly email: string },
	purpose: EmailTokenPurpose,
	now: Date = new Date(),
): Promise<string> {
	const token = randomToken();
	const tokenHash = sha256(token);
	await db.transaction(async (tx) => {
		const lock = `vrata.email_tokens:${purpose}:${userId}`;
		await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);
		await tx.insert(emailTokens).values({
			realmId,
			userId,
			purpose,
			tokenHash,
			addressHash: addressHash(email),
			expiresAt: new Date(now.getTime() + EMAIL_TOKEN_TTL_MS[purpose]),
		});
		await tx
			.delete(emailTokens)
			.where(
				and(
					eq(emailTokens.realmId, realmId),
					eq(emailTokens.userId, userId),
					eq(emailTokens.purpose, purpose),
					ne(emailTokens.tokenHash, tokenHash),
				),
			);
	});
	return token;
}

/** Makes every unused token of the user for this purpose worthless, once it has served. */
export async function voidEmailTokens(
	db: Database,
	realmId: string,
	userId: string,
	purpose: EmailTokenPurpose,
	now: Date = new Date(),
): Promise<void> {
	await db
		.update(emailTokens)
		.set({ usedAt: now })
		.where(
			and(
				eq(emailTokens.realmId, realmId),
				eq(emailTokens.userId, userId),
				eq(emailTokens.purpose, purpose),
				isNull(emailTokens.usedAt),
			),
		);
}

export type RedeemResult = { readonly ok: true; readonly userId: string } | { readonly ok: false };

/**
 * Redeems a token exactly once: one UPDATE marks it used only if it belongs to this realm, has this
 * purpose, is unused and unexpired, so two concurrent redemptions cannot both succeed. A token that went to an
 * address the user no longer has is none (one without an address was not sent by mail). Every failure looks
 * the same to the caller (SEC-AUTH-03).
 *
 * The user is locked before the token, as by an administrator who changes the user and deletes their tokens. The other
 * way round the two would wait for each other, and PostgreSQL would end one of them with an error.
 */
export async function redeemEmailToken(
	db: Database,
	realmId: string,
	token: string,
	purpose: EmailTokenPurpose,
	now: Date = new Date(),
): Promise<RedeemResult> {
	if (!TOKEN_FORMAT.test(token)) return { ok: false };
	const tokenHash = sha256(token);
	const [found] = await db
		.select({ userId: emailTokens.userId })
		.from(emailTokens)
		.where(
			and(
				eq(emailTokens.realmId, realmId),
				eq(emailTokens.tokenHash, tokenHash),
				eq(emailTokens.purpose, purpose),
			),
		);
	if (found === undefined) return { ok: false };
	const [user] = await db
		.select({ email: users.email })
		.from(users)
		.where(and(eq(users.realmId, realmId), eq(users.id, found.userId)))
		.for('no key update');
	if (user === undefined) return { ok: false };
	const [redeemed] = await db
		.update(emailTokens)
		.set({ usedAt: now })
		.where(
			and(
				eq(emailTokens.realmId, realmId),
				eq(emailTokens.tokenHash, tokenHash),
				eq(emailTokens.purpose, purpose),
				isNull(emailTokens.usedAt),
				gt(emailTokens.expiresAt, now),
			),
		)
		.returning({ userId: emailTokens.userId, sentTo: emailTokens.addressHash });
	if (redeemed === undefined) return { ok: false };
	const { userId, sentTo } = redeemed;
	if (sentTo !== null && !safeEqual(sentTo, addressHash(user.email))) return { ok: false };
	return { ok: true, userId };
}
