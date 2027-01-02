// SPDX-License-Identifier: Apache-2.0
'use client';

import type { TotpEnrollment } from '@vrata/contracts/interaction';
import { Button, buttonClasses, CopyIcon, DoneIcon, OpenIcon } from '@vrata/ui';
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type { ApiFailure, ApiResult } from '../../shared/api/result';
import { useAction } from '../../shared/lib/use-action';
import { FormError } from '../../shared/ui/form-error';
import { QrCode } from './qr-code';

export interface AuthenticatorKeyProps {
	readonly start: () => Promise<ApiResult<TotpEnrollment>>;
	readonly onFailure: (failure: ApiFailure) => void;
	/** The code form, shown once the key is on the page. */
	readonly children: ReactNode;
}

/**
 * Shows the new secret once. The server creates it on request, not when the page loads, and it
 * stays in this component's state (SEC-AUTH-11: it never leaves our origin).
 */
export function AuthenticatorKey({ start, onFailure, children }: AuthenticatorKeyProps) {
	const t = useTranslations('authenticator');
	const { busy, failure, run } = useAction(onFailure);
	const [key, setKey] = useState<TotpEnrollment>();
	const [copied, setCopied] = useState(false);
	if (key === undefined) {
		return (
			<>
				<FormError error={failure?.error} />
				<Button size="lg" disabled={busy} onClick={() => void run(start, setKey)}>
					{t('start')}
				</Button>
			</>
		);
	}
	return (
		<>
			{key.uri.startsWith('otpauth://totp/') && (
				<>
					<a
						href={key.uri}
						className={buttonClasses({ size: 'lg', className: 'md:hidden' })}
					>
						<OpenIcon className="size-5" />
						{t('open')}
					</a>
					<div>
						<p>{t('scan')}</p>
						<div className="mt-3">
							<QrCode value={key.uri} label={t('qr')} />
						</div>
					</div>
				</>
			)}
			<div>
				<p>{t('key')}</p>
				<p dir="ltr" className="mt-1 font-mono wrap-anywhere rtl:text-end">
					{(key.secret.match(/.{1,4}/g) ?? []).join(' ')}
				</p>
				<Button
					variant="link"
					onClick={() => {
						navigator.clipboard.writeText(key.secret).then(
							() => {
								setCopied(true);
							},
							// Blocked by the browser: the key stands above, to be copied by hand.
							() => {
								setCopied(false);
							},
						);
					}}
				>
					{copied ? (
						<DoneIcon className="size-[18px]" />
					) : (
						<CopyIcon className="size-[18px]" />
					)}
					{copied ? t('copied') : t('copy')}
				</Button>
			</div>
			<p className="text-sm font-medium">{t('then')}</p>
			{children}
		</>
	);
}
