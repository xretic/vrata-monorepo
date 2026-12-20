// SPDX-License-Identifier: Apache-2.0
import { readJsonWrite } from '@vrata/next-kit';
import { z } from 'zod';
import { getConfig } from '../../../server/config';
import { endSession, readSession } from '../../../server/session';
import { signOutUrl } from '../../../server/vrata';

export async function POST(request: Request) {
  const write = await readJsonWrite(request, getConfig().publicDemoUrl, z.strictObject({}));
  if (!write.ok) return Response.json({ error: write.error }, { status: 400 });
  const session = await readSession();
  await endSession();
  const signedIn = session !== undefined && 'signedIn' in session;
  return Response.json({ redirectTo: signedIn ? (await signOutUrl()).href : '/' });
}
