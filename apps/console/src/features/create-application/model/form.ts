// SPDX-License-Identifier: Apache-2.0
import { clientIdParam } from '@vrata/contracts/admin';
import { z } from 'zod';
import { pageProblem } from '../../../entities/client';

const page = z
	.string()
	.trim()
	.superRefine((value, ctx) => {
		const problem = pageProblem(value);
		if (problem !== undefined) ctx.addIssue({ code: 'custom', message: problem });
	});

/** What the form asks, and what admin-api needs to know. Issue messages are codes, not texts. */
export const newApplicationSchema = z.object({
	name: z.string().trim().min(1).max(100),
	clientId: clientIdParam,
	verifyEmailUri: page,
	resetPasswordUri: page,
});
export type NewApplication = z.infer<typeof newApplicationSchema>;
