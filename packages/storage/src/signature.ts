// SPDX-License-Identifier: Apache-2.0
// AWS Signature Version 4 for requests without a query string, which is all that we send.
// https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
// A hundred lines instead of the AWS SDK: the SDK brings its own HTTP client, which would go around the egress
// guard (SEC-NET-01), and a few dozen packages. The test uses the example that AWS publishes.

import { hmacSha256, sha256 } from '@vrata/crypto';

export interface SigningKeys {
	readonly accessKeyId: string;
	readonly secretAccessKey: string;
	readonly region: string;
}

export interface UnsignedRequest {
	readonly method: 'GET' | 'PUT' | 'DELETE';
	readonly url: URL;
	/** Lower-case names, without `host` and `x-amz-*`. */
	readonly headers: Readonly<Record<string, string>>;
	readonly body: Uint8Array;
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

/** The headers to send: those of the request and what signs them. `host` is signed, and sent by the client. */
export function signRequest(
	request: UnsignedRequest,
	keys: SigningKeys,
	now: Date,
): Readonly<Record<string, string>> {
	const timestamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
	const date = timestamp.slice(0, 8);
	const payloadHash = hex(sha256(request.body));
	const headers: Record<string, string> = {
		...request.headers,
		'x-amz-content-sha256': payloadHash,
		'x-amz-date': timestamp,
	};
	const signed = Object.entries({ ...headers, host: request.url.host }).sort(([a], [b]) =>
		a < b ? -1 : 1,
	);
	const names = signed.map(([name]) => name).join(';');
	const canonical = [
		request.method,
		request.url.pathname,
		'',
		...signed.map(([name, value]) => `${name}:${value.trim()}`),
		'',
		names,
		payloadHash,
	].join('\n');
	const scope = `${date}/${keys.region}/s3/aws4_request`;
	const text = ['AWS4-HMAC-SHA256', timestamp, scope, hex(sha256(canonical))].join('\n');
	const key = [date, keys.region, 's3', 'aws4_request'].reduce<string | Uint8Array>(
		(previous, part) => hmacSha256(previous, part),
		`AWS4${keys.secretAccessKey}`,
	);
	const signature = hex(hmacSha256(key, text));
	return {
		...headers,
		authorization: `AWS4-HMAC-SHA256 Credential=${keys.accessKeyId}/${scope},SignedHeaders=${names},Signature=${signature}`,
	};
}
