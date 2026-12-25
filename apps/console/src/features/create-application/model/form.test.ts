// SPDX-License-Identifier: Apache-2.0
import { clientCreateRequest } from '@vrata/contracts/admin';
import { describe, expect, it } from 'vitest';
import { newApplicationSchema, toCreateRequest, type NewApplication } from './form';

const input: NewApplication = {
	kind: 'server',
	name: 'Warehouse',
	clientId: 'warehouse',
	uri: 'https://warehouse.example.com/callback',
	ownApp: false,
};

describe('new application', () => {
	it.each(['server', 'public'] as const)('admin-api accepts a %s application', (kind) => {
		const request = toCreateRequest({ ...input, kind });
		expect(clientCreateRequest.parse(request)).toEqual(request);
	});

	it('needs a redirect URI', () => {
		const { error } = newApplicationSchema.safeParse({ ...input, uri: '' });
		expect(error?.issues[0]).toMatchObject({ path: ['uri'], message: 'notUrl' });
	});

	it('does not offer a service without a user, which admin-api refuses', () => {
		expect(newApplicationSchema.safeParse({ ...input, kind: 'service' }).success).toBe(false);
	});

	it('asks for consent unless the administrator says the application is ours', () => {
		expect(toCreateRequest(input).firstParty).toBe(false);
		expect(toCreateRequest({ ...input, ownApp: true }).firstParty).toBe(true);
	});
});
