// SPDX-License-Identifier: Apache-2.0
import { passwordResetComplete, passwordChanged } from '@vrata/contracts/interaction';
import { accountRoute } from '../../../../../../../server/account-route';

export const POST = accountRoute('password-reset/complete', passwordResetComplete, passwordChanged);
