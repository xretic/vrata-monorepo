// SPDX-License-Identifier: Apache-2.0
import { redirect } from 'next/navigation';
import { startSession } from '../../../server/session';
import { startSignIn } from '../../../server/vrata';

export async function GET() {
  const { url, pending } = await startSignIn();
  await startSession({ pending });
  redirect(url.href);
}
