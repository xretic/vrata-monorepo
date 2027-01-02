// SPDX-License-Identifier: Apache-2.0
// Shared by the BFF route handlers under src/app/api: what they accept and what they answer
// when something fails. `getAdminApi`, which every one of them calls, checks the session.
import 'server-only';

import { readJsonWrite } from '@vrata/next-kit';
import type { z } from 'zod';
import { AdminApiError, type AdminApiErrorCode } from './admin-api/admin-api';
import { consoleOrigin } from './config';

const STATUS: Readonly<Record<AdminApiErrorCode, number>> = {
	invalid_request: 400,
	signed_out: 401,
	forbidden: 403,
	not_found: 404,
	conflict: 409,
	weak_password: 422,
	too_many: 429,
	unavailable: 503,
};

/** Checks path parameters, query strings and bodies. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
	const result = schema.safeParse(value);
	if (!result.success) throw new AdminApiError('invalid_request');
	return result.data;
}

export function parseQuery<S extends z.ZodType>(schema: S, request: Request): z.output<S> {
	return parse(schema, Object.fromEntries(new URL(request.url).searchParams));
}

/** Reads a write after checking where it comes from (SEC-SESS-03). */
export async function readWrite<S extends z.ZodType>(
	schema: S,
	request: Request,
): Promise<z.output<S>> {
	const write = await readJsonWrite(request, consoleOrigin(), schema);
	if (!write.ok) throw new AdminApiError(write.error);
	return write.value;
}

/** Answers with JSON that no cache keeps. Failures carry a code, never a message. */
export async function respond(work: () => Promise<object>): Promise<Response> {
	const headers = { 'Cache-Control': 'no-store' };
	try {
		return Response.json(await work(), { headers });
	} catch (error) {
		if (!(error instanceof AdminApiError)) throw error;
		return Response.json({ error: error.code }, { status: STATUS[error.code], headers });
	}
}

/** Passes a picture on. The browser keeps it: every picture has a name of its own (ADR-0025). */
export async function respondPicture(
	work: () => Promise<{ readonly bytes: ArrayBuffer; readonly type: string }>,
): Promise<Response> {
	try {
		const { bytes, type } = await work();
		return new Response(bytes, {
			headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400, immutable' },
		});
	} catch (error) {
		if (!(error instanceof AdminApiError)) throw error;
		return new Response(null, {
			status: STATUS[error.code],
			headers: { 'Cache-Control': 'no-store' },
		});
	}
}
