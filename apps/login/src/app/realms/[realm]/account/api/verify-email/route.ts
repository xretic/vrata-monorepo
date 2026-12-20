// SPDX-License-Identifier: Apache-2.0
import { verifyEmailRequest, emailVerified } from '@vrata/contracts/interaction';
import { accountRoute } from '../../../../../../server/account-route';

export const POST = accountRoute('verify-email', verifyEmailRequest, emailVerified);
