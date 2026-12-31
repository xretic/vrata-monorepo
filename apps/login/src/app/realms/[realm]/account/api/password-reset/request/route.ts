// SPDX-License-Identifier: Apache-2.0
import { passwordResetSubmission, registerAccepted } from '@vrata/contracts/interaction';
import { accountRoute } from '../../../../../../../server/account-route';

export const POST = accountRoute(
	'password-reset/request',
	passwordResetSubmission,
	registerAccepted,
);
