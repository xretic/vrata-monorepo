// SPDX-License-Identifier: Apache-2.0
import { readJsonWrite } from '@vrata/next-kit';
import { z } from 'zod';
import { getConfig } from '../../../server/config';
import { endSession, readSession } from '../../../server/session';
import { revoke, signOutUrl } from '../../../server/vrata';

export async function POST(request: Request) {
	const write = await readJsonWrite(request, getConfig().publicDemoUrl, z.strictObject({}));
	if (!write.ok) return Response.json({ error: write.error }, { status: 400 });
	const session = await readSession();
	await endSession();
	if (session === undefined || !('signedIn' in session))
		return Response.json({ redirectTo: '/' });
	if (session.signedIn.via === 'redirect') {
		return Response.json({ redirectTo: (await signOutUrl()).href });
	}
	try {
		await revoke(session.signedIn);
	} catch {
		// Signed out here all the same; the tokens were only in the session that is gone.
		console.error('could not revoke the tokens');
	}
	return Response.json({ redirectTo: '/' });
}
