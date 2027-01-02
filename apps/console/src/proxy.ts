// SPDX-License-Identifier: Apache-2.0
// SEC-WEB-01, SEC-WEB-02: sets headers and nothing else. Never put authorization here (ADR-0013).
import { pageSecurity } from '@vrata/next-kit';
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
	const security = pageSecurity(request, {
		nonce: btoa(crypto.randomUUID()),
		development: process.env.NODE_ENV === 'development',
	});
	const response = NextResponse.next({ request: { headers: security.request } });
	for (const [name, value] of Object.entries(security.response))
		response.headers.set(name, value);
	// What is set here wins over the route, which lets the browser keep a picture (ADR-0025).
	if (request.nextUrl.pathname.startsWith('/api/avatars/'))
		response.headers.delete('Cache-Control');
	return response;
}

// Everything but the immutable build output, which has no use for a nonce.
export const config = { matcher: '/((?!_next/static/).*)' };
