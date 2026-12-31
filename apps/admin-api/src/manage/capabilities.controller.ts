// SPDX-License-Identifier: Apache-2.0
// GET /v1/capabilities (B1.20, ADR-0014 §5): the console hides what this server does not offer.

import { Controller, Get, Inject } from '@nestjs/common';
import type { CapabilitiesResponse } from '@vrata/contracts/admin';
import { AdminRoute } from '../auth/admin.guard.js';

export const CAPABILITIES = Symbol('CAPABILITIES');

/** Core features of this API version; may grow. */
export const CORE_FEATURES = ['realms', 'clients', 'users', 'audit', 'members'] as const;

@Controller('capabilities')
export class CapabilitiesController {
	readonly #capabilities: CapabilitiesResponse;

	constructor(@Inject(CAPABILITIES) capabilities: CapabilitiesResponse) {
		this.#capabilities = capabilities;
	}

	@Get()
	@AdminRoute('read')
	get(): CapabilitiesResponse {
		return this.#capabilities;
	}
}
