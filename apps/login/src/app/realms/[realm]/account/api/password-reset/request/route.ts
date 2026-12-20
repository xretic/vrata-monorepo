// SPDX-License-Identifier: Apache-2.0
import { passwordResetRequest, registerAccepted } from '@vrata/contracts/interaction';
import { accountRoute } from '../../../../../../../server/account-route';

export const POST = accountRoute('password-reset/request', passwordResetRequest, registerAccepted);
