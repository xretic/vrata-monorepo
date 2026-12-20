// SPDX-License-Identifier: Apache-2.0
import { finishSignIn } from '../../../../server/auth';

export function GET(request: Request) {
  return finishSignIn(request);
}
