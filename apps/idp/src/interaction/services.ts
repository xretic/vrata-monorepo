// SPDX-License-Identifier: Apache-2.0
// What the interaction controllers need, injected by bootstrap (runtime.ts in production).

import type { PasswordAuthenticator } from '../authn/password.js';
import type { TotpService } from '../authn/totp.js';
import type { WorkLimiter } from '../authn/work-limiter.js';
import type { PasswordReset } from '../registration/password-reset.js';
import type { Registration } from '../registration/registration.js';
import type { ProviderRegistry } from '../oidc/registry.js';
import type { AttemptLimits, LimitedAction } from '../security/attempt-limits.js';
import type { Challenges } from '../security/challenge.js';
import type { EmailVerification } from '../registration/verify-email.js';

export interface LoginEvent {
	readonly realmId: string;
	readonly outcome: 'success' | 'failure';
	/** Known only when the e-mail matched an account. The e-mail itself is never recorded. */
	readonly userId?: string;
	readonly reason?: string;
	readonly clientId?: string;
	readonly ip?: string;
	readonly userAgent?: string;
	/** Through the headless API: the site named the address, we did not see it (SEC-API-05). */
	readonly headless?: true;
}

/** Somebody ran into a limit (SEC-AUTH-04). */
export interface LimitEvent {
	readonly realmId: string;
	readonly limit: 'sign_in' | LimitedAction;
	readonly clientId?: string;
	readonly ip?: string;
	readonly userAgent?: string;
	/** As in `LoginEvent`. */
	readonly headless?: true;
	/** Not refused for good: the browser was asked for a proof of work. */
	readonly challenged?: true;
}

export interface InteractionServices {
	/** SEC-AUTH-04: asked before anything that costs argon2 work or sends a mail. */
	readonly limits: AttemptLimits;
	/** SEC-AUTH-04: proof of work for browsers, once there were many failures. */
	readonly challenges: Challenges;
	/** Audit event for a refused attempt. */
	limited(event: LimitEvent): Promise<void>;
	readonly passwords: PasswordAuthenticator;
	/** Audit event; on success also records the login, in one transaction. */
	login(event: LoginEvent): Promise<void>;
	readonly registration: Registration;
	readonly passwordReset: PasswordReset;
	/** Second factor (B1.16). */
	readonly totp: TotpService;
	/** Bounds concurrent argon2 work (sign-in, registration, reset); unbounded when absent. */
	readonly passwordWork?: WorkLimiter;
	/** Redeems an e-mail verification token of the realm (B1.14). */
	readonly emailVerification: EmailVerification;
}

export interface InteractionDeps extends InteractionServices {
	readonly registry: ProviderRegistry;
	/** VRATA_PUBLIC_AUTH_URL: the only accepted Origin (SEC-SESS-03). */
	readonly publicAuthUrl: string;
}

export const INTERACTION_DEPS = Symbol('INTERACTION_DEPS');
