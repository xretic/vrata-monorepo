// SPDX-License-Identifier: Apache-2.0
// One suite for both stores: the services must not notice which one the installation chose.
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Secret } from '@vrata/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createObjectStore } from './create.js';
import { localStore } from './local.js';
import type { ObjectStore } from './store.js';

interface Received {
	readonly method: string;
	readonly url: string;
	readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}
const objects = new Map<string, Buffer>();
const received: Received[] = [];
let answer: number | undefined;
let server: Server;
let directory: string;
const stores = {} as Record<'local' | 's3', ObjectStore>;
const secret = `fake-${String(Date.now())}`.padEnd(40, 'x');

beforeAll(async () => {
	directory = await mkdtemp(path.join(tmpdir(), 'vrata-storage-'));
	server = createServer((request, response) => {
		const { method = '', url = '', headers } = request;
		const chunks: Buffer[] = [];
		request.on('data', (chunk: Buffer) => chunks.push(chunk));
		request.on('end', () => {
			received.push({ method, url, headers });
			if (answer !== undefined) {
				response.writeHead(answer).end();
				return;
			}
			if (method === 'PUT') objects.set(url, Buffer.concat(chunks));
			if (method === 'DELETE') objects.delete(url);
			const found = objects.get(url);
			if (method === 'GET' && found === undefined) response.writeHead(404).end();
			else response.writeHead(method === 'DELETE' ? 204 : 200).end(found);
		});
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as AddressInfo;
	stores.local = createObjectStore({ kind: 'local', directory }, 'test');
	stores.s3 = createObjectStore(
		{
			kind: 's3',
			bucket: 'pictures',
			region: 'eu-central-1',
			endpoint: `http://127.0.0.1:${String(port)}/`,
			accessKeyId: 'fake-id',
			secretAccessKey: new Secret(secret),
		},
		'test',
	);
});
beforeEach(() => {
	answer = undefined;
	received.length = 0;
});
afterAll(async () => {
	await stores.local.close();
	await stores.s3.close();
	server.close();
	await rm(directory, { recursive: true });
});

describe.each(['local', 's3'] as const)('%s', (kind) => {
	it('keeps, replaces and deletes an object', async () => {
		const store = stores[kind];
		const key = 'avatars/realm/one.png';
		expect(await store.get(key)).toBeUndefined();
		await store.put(key, new Uint8Array([1, 2, 3]), 'image/png');
		await store.put(key, new Uint8Array([4, 5]), 'image/png');
		expect(await store.get(key)).toEqual(new Uint8Array([4, 5]));
		await store.delete(key);
		await store.delete(key);
		expect(await store.get(key)).toBeUndefined();
	});

	it('SEC-FILE-02: refuses a key that leads somewhere else', async () => {
		for (const key of ['../x', 'a/../../x', '/x', 'a//b', '.env', 'a\\b', 'a b', 'a?b', '']) {
			const store = stores[kind];
			await expect(store.get(key), key).rejects.toThrow('not a valid key');
			await expect(
				(async () => store.put(key, new Uint8Array(), 'image/png'))(),
				key,
			).rejects.toThrow('not a valid key');
		}
		expect(received).toEqual([]);
	});
});

describe('local store', () => {
	it('leaves no unfinished file behind', async () => {
		await stores.local.put('whole/file.png', new Uint8Array(10), 'image/png');
		expect(await readdir(path.join(directory, 'whole'))).toEqual(['file.png']);
	});

	it('SEC-DATA-03: says what went wrong without the path', async () => {
		const file = path.join(directory, 'not-a-folder');
		await writeFile(file, '');
		await expect(localStore(file).put('a.png', new Uint8Array(), 'image/png')).rejects.toThrow(
			/^storage local: E[A-Z]+$/,
		);
	});
});

describe('S3 store', () => {
	it('signs every request and never sends the secret', async () => {
		await stores.s3.put('avatars/a.png', new Uint8Array([1]), 'image/png');
		const [request] = received;
		expect(request).toMatchObject({ method: 'PUT', url: '/pictures/avatars/a.png' });
		expect(request?.headers['content-type']).toBe('image/png');
		expect(request?.headers['authorization']).toMatch(
			/^AWS4-HMAC-SHA256 Credential=fake-id\/\d{8}\/eu-central-1\/s3\/aws4_request,SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date,Signature=[0-9a-f]{64}$/,
		);
		expect(JSON.stringify(request)).not.toContain(secret);
	});

	it('SEC-DATA-03: an error names the status only', async () => {
		answer = 403;
		for (const work of [
			() => stores.s3.get('a.png'),
			() => stores.s3.delete('a.png'),
			() => stores.s3.put('a.png', new Uint8Array(), 'image/png'),
		])
			await expect(work()).rejects.toThrow(/^storage s3: status 403$/);
	});

	it('SEC-NET-01: reaches no address of an internal network in production', async () => {
		const store = createObjectStore(
			{
				kind: 's3',
				bucket: 'pictures',
				region: 'eu-central-1',
				endpoint: 'https://10.0.0.1',
				accessKeyId: 'fake-id',
				secretAccessKey: new Secret(secret),
			},
			'production',
		);
		await expect(store.get('a.png')).rejects.toThrow('storage s3: blocked_destination');
		await store.close();
	});
});
