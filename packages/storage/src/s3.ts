// SPDX-License-Identifier: Apache-2.0
// Amazon S3, or a server that speaks its protocol, through the egress guard (SEC-NET-01). The bucket stays
// private: nobody but the services reads it, and they check what they hand out.

import type { EgressClient, EgressResult } from '@vrata/egress';
import { signRequest, type UnsignedRequest } from './signature.js';
import { keySegments, StorageError, type ObjectStore } from './store.js';

export interface S3Settings {
	readonly bucket: string;
	readonly region: string;
	/** Another server than Amazon's. The bucket is then the first part of the path. */
	readonly endpoint: string | undefined;
	readonly accessKeyId: string;
	readonly secretAccessKey: { reveal(): string };
}

export function s3Store(
	client: EgressClient,
	settings: S3Settings,
	/** Replaced in tests. */
	now: () => Date = () => new Date(),
): ObjectStore {
	const base =
		settings.endpoint === undefined
			? `https://${settings.bucket}.s3.${settings.region}.amazonaws.com`
			: `${settings.endpoint.replace(/\/$/, '')}/${settings.bucket}`;

	async function send(
		method: UnsignedRequest['method'],
		key: string,
		body: Uint8Array = new Uint8Array(),
		headers: Readonly<Record<string, string>> = {},
	): Promise<EgressResult> {
		const url = new URL(`${base}/${keySegments(key).join('/')}`);
		const signed = signRequest(
			{ method, url, headers, body },
			{
				accessKeyId: settings.accessKeyId,
				secretAccessKey: settings.secretAccessKey.reveal(),
				region: settings.region,
			},
			now(),
		);
		return client.request(url.href, {
			method,
			headers: signed,
			...(method === 'PUT' ? { body } : {}),
		});
	}

	const isMissing = (result: EgressResult) => !result.ok && result.status === 404;
	const failed = (result: Extract<EgressResult, { ok: false }>) =>
		new StorageError(
			's3',
			result.status === undefined ? result.error : `status ${String(result.status)}`,
		);

	return {
		async put(key, bytes, contentType) {
			const result = await send('PUT', key, bytes, { 'content-type': contentType });
			if (!result.ok) throw failed(result);
		},
		async get(key) {
			const result = await send('GET', key);
			if (result.ok) return result.response.body;
			if (isMissing(result)) return undefined;
			throw failed(result);
		},
		async delete(key) {
			const result = await send('DELETE', key);
			if (!result.ok && !isMissing(result)) throw failed(result);
		},
		close: () => client.close(),
	};
}
