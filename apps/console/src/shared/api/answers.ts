// SPDX-License-Identifier: Apache-2.0
// The answers of admin-api as the console reads them, on the server and again in the browser.
// admin-api may be newer or older than the console while an installation is updated, and an open page
// may be older than both; answers of v1 may gain fields (ADR-0016). So unknown fields are dropped, not
// refused: otherwise the answer with a new client's secret, which is shown only once, would be lost.
import * as contract from '@vrata/contracts/admin';
import { z } from 'zod';

const roleLabel = contract.roleLabel.strip();
/** An admin-api from before there were pictures says nothing about them. */
const avatar = z.string().nullable().default(null);
export const clientResponse = contract.clientResponse.extend({ avatar }).strip();
export const realmResponse = contract.realmResponse
	.extend({ avatar, roles: z.array(roleLabel).nullable() })
	.strip();
export const avatarResponse = contract.avatarResponse.strip();
export const roleResponse = contract.roleResponse.strip();
export const roleChangedResponse = contract.roleChangedResponse.strip();
export const clientCreatedResponse = contract.clientCreatedResponse
	.extend({ client: clientResponse })
	.strip();
export const clientSecretResponse = contract.clientSecretResponse.strip();
export const userResponse = contract.userResponse.extend({ avatar }).strip();
export const userDetailsResponse = contract.userDetailsResponse
	.extend({ avatar, roles: z.array(roleLabel).default([]) })
	.strip();
export const userCommandResponse = contract.userCommandResponse.strip();
export const memberResponse = contract.memberResponse.extend({ roles: z.array(roleLabel) }).strip();
export const memberChangedResponse = contract.memberChangedResponse.strip();
export const invitationResponse = contract.invitationResponse
	.extend({ role: roleLabel.nullable() })
	.strip();
export const receivedInvitationResponse = contract.receivedInvitationResponse
	.extend({
		realm: contract.receivedInvitationResponse.shape.realm.strip(),
		role: roleLabel,
	})
	.strip();
export const invitationAnsweredResponse = contract.invitationAnsweredResponse.strip();
export const meResponse = contract.meResponse
	.extend({ account: userDetailsResponse.nullable() })
	.strip();
export const auditEventResponse = contract.auditEventResponse.strip();

export const pageOf = <T extends z.ZodType>(item: T) =>
	z.object({ items: z.array(item), next: z.string().nullable() });
