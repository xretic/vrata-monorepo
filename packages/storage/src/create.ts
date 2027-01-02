// SPDX-License-Identifier: Apache-2.0
import type { StorageConfig, VrataEnv } from '@vrata/config';
import { createEgressClient } from '@vrata/egress';
import { localStore } from './local.js';
import { s3Store } from './s3.js';
import type { ObjectStore } from './store.js';

/** The store that the installation chose with VRATA_STORAGE. */
export function createObjectStore(config: StorageConfig, environment: VrataEnv): ObjectStore {
	if (config.kind === 'local') return localStore(config.directory);
	// The configuration allows plain http only outside production and only to an IP address, for a test server
	// on the developer's machine; the guard checks again.
	const local =
		config.endpoint?.startsWith('http:') === true ? [new URL(config.endpoint).hostname] : [];
	return s3Store(
		createEgressClient({
			environment,
			...(local.length === 0
				? {}
				: { allowHttpHosts: local, allowedPrivateAddresses: local }),
		}),
		config,
	);
}
