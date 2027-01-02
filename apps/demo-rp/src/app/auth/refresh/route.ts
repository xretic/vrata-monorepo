// SPDX-License-Identifier: Apache-2.0
import { readJsonWrite } from '@vrata/next-kit';
import { z } from 'zod';
import { getConfig } from '../../../server/config';
import { endSession, refreshSession } from '../../../server/session';
import { refresh } from '../../../server/vrata';

export async function POST(request: Request) {
	const write = await readJsonWrite(request, getConfig().publicDemoUrl, z.strictObject({}));
	if (!write.ok) return Response.json({ error: write.error }, { status: 400 });
	try {
		await refreshSession(refresh);
	} catch {
		// Vrata ended the session: so does the application.
		await endSession();
	}
	return Response.json({ redirectTo: '/' });
}
