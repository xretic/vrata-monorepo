// SPDX-License-Identifier: Apache-2.0
import { redirect } from 'next/navigation';
import { readSession, startSession, type SignedIn } from '../../../server/session';
import { finishSignIn } from '../../../server/vrata';

export async function GET(request: Request) {
  const session = await readSession();
  // No sign-in was started in this browser: ignore the answer.
  if (session === undefined || !('pending' in session)) redirect('/?failed');
  let signedIn: SignedIn;
  try {
    signedIn = await finishSignIn(new URL(request.url).search, session.pending);
  } catch (error) {
    // The code says what went wrong; the message can hold parts of the answer.
    const code: unknown = error instanceof Error && 'code' in error ? error.code : undefined;
    console.error(`sign-in failed: ${typeof code === 'string' ? code : 'unexpected error'}`);
    redirect('/?failed');
  }
  await startSession({ signedIn });
  redirect('/');
}
