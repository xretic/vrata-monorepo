// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { signRequest } from './signature.js';

describe('signRequest', () => {
	// The example, with its made-up key, is in the AWS documentation named in signature.ts.
	it('gives the signature that AWS publishes for its example', () => {
		const headers = signRequest(
			{
				method: 'GET',
				url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
				headers: { range: 'bytes=0-9' },
				body: new Uint8Array(),
			},
			{
				accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
				secretAccessKey: ['wJalrXUtnFEMI', 'K7MDENG', 'bPxRfiCYEXAMPLEKEY'].join('/'),
				region: 'us-east-1',
			},
			new Date('2013-05-24T00:00:00Z'),
		);
		expect(headers['x-amz-date']).toBe('20130524T000000Z');
		expect(headers['authorization']).toBe(
			'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
		);
	});
});
