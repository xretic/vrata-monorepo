// SPDX-License-Identifier: Apache-2.0
import { clientCreateRequest } from '@vrata/contracts/admin';
import { describe, expect, it } from 'vitest';
import { newApplicationSchema } from './form';

const input = {
	name: ' Warehouse ',
	clientId: 'warehouse',
	verifyEmailUri: 'https://warehouse.example.com/verify',
	resetPasswordUri: 'https://warehouse.example.com/reset ',
};

describe('new application', () => {
	it('is what admin-api accepts', () => {
		const request = newApplicationSchema.parse(input);
		expect(clientCreateRequest.parse(request)).toEqual(request);
		expect(request).toEqual({
			...input,
			name: 'Warehouse',
			resetPasswordUri: 'https://warehouse.example.com/reset',
		});
	});

	it.each(['verifyEmailUri', 'resetPasswordUri'])('needs %s', (field) => {
		const { error } = newApplicationSchema.safeParse({ ...input, [field]: '' });
		expect(error?.issues).toMatchObject([{ path: [field], message: 'missing' }]);
	});
});
