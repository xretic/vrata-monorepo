// SPDX-License-Identifier: Apache-2.0
import { sameOriginUrl } from '../api/same-origin';

export type Navigate = (redirectTo: string) => boolean;

/** Follows the idp's `redirectTo`; false if it is not on our origin (SEC-WEB-06). */
export const followRedirect: Navigate = (redirectTo) => {
	const url = sameOriginUrl(redirectTo, window.location.origin);
	if (url === undefined) return false;
	window.location.assign(url);
	return true;
};

/**
 * Leaves for the application after a sign-out: often another origin, so there is nothing to compare
 * with. The idp sends only a registered `post_logout_redirect_uri` or its own page, and the contract
 * (`logoutRedirect`) lets only web addresses through.
 */
export const leaveTo = (redirectTo: string): void => {
	window.location.assign(redirectTo);
};
