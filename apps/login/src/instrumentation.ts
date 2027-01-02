// SPDX-License-Identifier: Apache-2.0
/** Stops a production server with a list of problems if its configuration is wrong. */
export async function register() {
	if (process.env['NEXT_RUNTIME'] === 'nodejs' && process.env.NODE_ENV === 'production') {
		const { legalConfig, loadConfigOrExit, loginConfig } = await import('@vrata/config/login');
		loadConfigOrExit(loginConfig);
		loadConfigOrExit(legalConfig);
	}
}
