// SPDX-License-Identifier: Apache-2.0
import {
	AddIcon,
	AuditIcon,
	DangerIcon,
	DisableIcon,
	EditIcon,
	EnableIcon,
	IconTile,
	KeyIcon,
	MailIcon,
	MailSentIcon,
	NewUserIcon,
	PasswordIcon,
	SecureIcon,
	SignInIcon,
	SignOutIcon,
	type IconTileProps,
} from '@vrata/ui';
import { auditActionKey, type AuditEvent } from '../model/actions';

type Picture = Pick<IconTileProps, 'icon' | 'tone'>;
type ActionKey = NonNullable<ReturnType<typeof auditActionKey>>;

/** Green lets in, blue is about accounts, amber about secrets, rose needs a look. */
const PICTURES: Readonly<Record<ActionKey, Picture>> = {
	user_login: { icon: SignInIcon, tone: 'green' },
	user_rate_limited: { icon: DangerIcon, tone: 'rose' },
	user_registered: { icon: NewUserIcon, tone: 'blue' },
	user_registration_attempted: { icon: NewUserIcon, tone: 'neutral' },
	user_email_verified: { icon: MailSentIcon, tone: 'blue' },
	user_password_reset_requested: { icon: MailIcon, tone: 'amber' },
	user_password_reset: { icon: PasswordIcon, tone: 'amber' },
	user_disabled: { icon: DisableIcon, tone: 'rose' },
	user_enabled: { icon: EnableIcon, tone: 'green' },
	user_sessions_revoked: { icon: SignOutIcon, tone: 'rose' },
	user_logout: { icon: SignOutIcon, tone: 'neutral' },
	user_mfa_enrolled: { icon: SecureIcon, tone: 'green' },
	user_mfa_verified: { icon: SecureIcon, tone: 'green' },
	token_reuse_detected: { icon: DangerIcon, tone: 'rose' },
	realm_created: { icon: AddIcon, tone: 'violet' },
	client_created: { icon: AddIcon, tone: 'violet' },
	client_updated: { icon: EditIcon, tone: 'violet' },
	client_headless_changed: { icon: PasswordIcon, tone: 'amber' },
	client_email_links_changed: { icon: MailIcon, tone: 'amber' },
	client_secret_rotated: { icon: KeyIcon, tone: 'amber' },
	admin_bootstrap: { icon: SecureIcon, tone: 'violet' },
	admin_recovered: { icon: SecureIcon, tone: 'amber' },
	signing_key_revoked: { icon: KeyIcon, tone: 'rose' },
};
const UNKNOWN: Picture = { icon: AuditIcon, tone: 'neutral' };

export function AuditPicture({ action, outcome }: Pick<AuditEvent, 'action' | 'outcome'>) {
	const key = auditActionKey(action);
	const { icon, tone } = key === undefined ? UNKNOWN : PICTURES[key];
	return <IconTile icon={icon} tone={outcome === 'failure' ? 'rose' : tone} />;
}
