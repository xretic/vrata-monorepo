// SPDX-License-Identifier: Apache-2.0
import {
	AddIcon,
	AppearanceIcon,
	AuditIcon,
	DangerIcon,
	DisableIcon,
	EditIcon,
	EnableIcon,
	KeyIcon,
	MailIcon,
	MailSentIcon,
	NewUserIcon,
	PasswordIcon,
	SecureIcon,
	SignInIcon,
	SignOutIcon,
	cn,
	type Icon,
} from '@vrata/ui';
import { auditActionKey, type AuditEvent } from '../model/actions';

type ActionKey = NonNullable<ReturnType<typeof auditActionKey>>;

const PICTURES: Readonly<Record<ActionKey, Icon>> = {
	user_login: SignInIcon,
	user_rate_limited: DangerIcon,
	user_registered: NewUserIcon,
	user_registration_attempted: NewUserIcon,
	user_email_verified: MailSentIcon,
	user_password_reset_requested: MailIcon,
	user_password_reset: PasswordIcon,
	user_disabled: DisableIcon,
	user_enabled: EnableIcon,
	user_sessions_revoked: SignOutIcon,
	token_reuse_detected: DangerIcon,
	realm_created: AddIcon,
	realm_branding_changed: AppearanceIcon,
	client_created: AddIcon,
	client_updated: EditIcon,
	client_headless_changed: PasswordIcon,
	client_email_links_changed: MailIcon,
	client_secret_rotated: KeyIcon,
	admin_bootstrap: SecureIcon,
};

export function AuditPicture({ action, outcome }: Pick<AuditEvent, 'action' | 'outcome'>) {
	const key = auditActionKey(action);
	const Picture = key === undefined ? AuditIcon : PICTURES[key];
	return (
		<Picture
			className={cn(
				'size-5 flex-none',
				outcome === 'failure' ? 'text-destructive' : 'text-muted-foreground',
			)}
		/>
	);
}
