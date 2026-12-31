// SPDX-License-Identifier: Apache-2.0
import type {
	InvitationResponse,
	MemberResponse,
	ReceivedInvitationResponse,
} from '@vrata/contracts/admin';

/** A person who manages the organization in the console. The users of its sites are `entities/user`. */
export type Member = MemberResponse;
export type Invitation = InvitationResponse;
export type ReceivedInvitation = ReceivedInvitationResponse;
