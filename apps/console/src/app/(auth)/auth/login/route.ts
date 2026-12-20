// SPDX-License-Identifier: Apache-2.0
import { redirect } from 'next/navigation';
import { startSignIn } from '../../../../server/auth';
import { isDemo } from '../../../../server/config';

export function GET(request: Request) {
  if (isDemo()) redirect('/');
  return startSignIn(request);
}
