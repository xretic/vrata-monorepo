// SPDX-License-Identifier: Apache-2.0
import { PublicAppIcon, ServerAppIcon, ServiceIcon, type Icon } from '@vrata/ui';
import type { ClientKind } from '../model/kind';

/** One icon per kind, the same in the list and in the form. */
export const CLIENT_PICTURES: Readonly<Record<ClientKind, Icon>> = {
	server: ServerAppIcon,
	public: PublicAppIcon,
	service: ServiceIcon,
};
