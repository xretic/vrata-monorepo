// SPDX-License-Identifier: Apache-2.0
import type { auditEventResponse } from '@vrata/contracts/admin';
import type { z } from 'zod';
import type { Messages } from '../../../shared/i18n/messages';

export type AuditEvent = z.infer<typeof auditEventResponse>;

type ActionKey = keyof Messages['audit']['actions'];

/** Actions the console has a name for. The server may send others; they show as they are. */
export const AUDIT_ACTIONS = [
	['user.login', 'user_login'],
	['user.rate_limited', 'user_rate_limited'],
	['user.registered', 'user_registered'],
	['user.registration_attempted', 'user_registration_attempted'],
	['user.email_verified', 'user_email_verified'],
	['user.password_reset_requested', 'user_password_reset_requested'],
	['user.password_reset', 'user_password_reset'],
	['user.disabled', 'user_disabled'],
	['user.enabled', 'user_enabled'],
	['user.sessions_revoked', 'user_sessions_revoked'],
	['user.logout', 'user_logout'],
	['user.mfa_enrolled', 'user_mfa_enrolled'],
	['user.mfa_verified', 'user_mfa_verified'],
	['token.reuse_detected', 'token_reuse_detected'],
	['realm.created', 'realm_created'],
	['client.created', 'client_created'],
	['client.updated', 'client_updated'],
	['client.headless_changed', 'client_headless_changed'],
	['client.email_links_changed', 'client_email_links_changed'],
	['client.secret_rotated', 'client_secret_rotated'],
	['admin.bootstrap', 'admin_bootstrap'],
	['admin.recovered', 'admin_recovered'],
	['signing_key.revoked', 'signing_key_revoked'],
] as const satisfies readonly (readonly [string, ActionKey])[];

const KEYS: ReadonlyMap<string, ActionKey> = new Map(AUDIT_ACTIONS);

export function auditActionKey(action: string): ActionKey | undefined {
	return KEYS.get(action);
}
