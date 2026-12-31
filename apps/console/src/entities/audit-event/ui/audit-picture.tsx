// SPDX-License-Identifier: Apache-2.0
import {
	AddIcon,
	AuditIcon,
	DangerIcon,
	DisableIcon,
	EditIcon,
	EnableIcon,
	FailureIcon,
	KeyIcon,
	MailIcon,
	MailSentIcon,
	NewUserIcon,
	PasswordIcon,
	RemoveUserIcon,
	SecureIcon,
	SignInIcon,
	SignOutIcon,
	UndoIcon,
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
	user_logout: SignOutIcon,
	user_mfa_enrolled: SecureIcon,
	user_mfa_verified: SecureIcon,
	token_reuse_detected: DangerIcon,
	realm_created: AddIcon,
	member_invited: MailIcon,
	member_invitation_withdrawn: UndoIcon,
	member_invitation_declined: FailureIcon,
	member_joined: NewUserIcon,
	member_role_changed: EditIcon,
	member_removed: RemoveUserIcon,
	member_left: SignOutIcon,
	client_created: AddIcon,
	client_updated: EditIcon,
	client_secret_rotated: KeyIcon,
	admin_bootstrap: SecureIcon,
	admin_recovered: SecureIcon,
	signing_key_revoked: KeyIcon,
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
