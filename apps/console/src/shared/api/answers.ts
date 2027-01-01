// SPDX-License-Identifier: Apache-2.0
// The answers of admin-api as the console reads them, on the server and again in the browser.
// admin-api may be newer or older than the console while an installation is updated, and an open page
// may be older than both; answers of v1 may gain fields (ADR-0016). So unknown fields are dropped, not
// refused: otherwise the answer with a new client's secret, which is shown only once, would be lost.
import * as contract from '@vrata/contracts/admin';
import { realmBrandingResponse as brandingContract } from '@vrata/contracts/branding';
import { z } from 'zod';

export const clientResponse = contract.clientResponse
	.extend({
		headless: z.boolean().default(false),
		verifyEmailUri: z.string().nullable().default(null),
		resetPasswordUri: z.string().nullable().default(null),
	})
	.strip();
export const realmResponse = contract.realmResponse.strip();
export const realmBrandingResponse = brandingContract.strip();
export const clientCreatedResponse = contract.clientCreatedResponse
	.extend({ client: clientResponse })
	.strip();
export const clientSecretResponse = contract.clientSecretResponse.strip();
export const userResponse = contract.userResponse.strip();
export const userDetailsResponse = contract.userDetailsResponse.strip();
export const userCommandResponse = contract.userCommandResponse.strip();
export const auditEventResponse = contract.auditEventResponse.strip();

export const pageOf = <T extends z.ZodType>(item: T) =>
	z.object({ items: z.array(item), next: z.string().nullable() });
