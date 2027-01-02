// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button, CopyIcon, DoneIcon } from '@vrata/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

export interface RequestExampleProps {
	readonly apiUrl: string;
	readonly clientId: string;
}

/** The first request of an integration, ready for a terminal. The secret is a placeholder: nobody can show it again. */
export function RequestExample({ apiUrl, clientId }: RequestExampleProps) {
	const t = useTranslations('application');
	const common = useTranslations('common');
	const [copied, setCopied] = useState(false);
	const command = [
		`curl ${apiUrl}/register \\`,
		`  --user '${clientId}:CLIENT_SECRET' \\`,
		`  --json '{`,
		`    "email": "alice@example.com",`,
		`    "password": "a long password of yours",`,
		`    "user_ip": "203.0.113.7"`,
		`  }'`,
	].join('\n');
	return (
		<figure className="mt-5">
			<div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
				<figcaption className="min-w-0 flex-1 basis-56">
					<p className="text-sm font-medium">{t('exampleTitle')}</p>
					<p className="mt-0.5 text-sm text-muted-foreground">{t('exampleText')}</p>
				</figcaption>
				<Button
					variant="link"
					className="me-0"
					onClick={() => {
						navigator.clipboard.writeText(command).then(
							() => {
								setCopied(true);
							},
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
					{copied ? common('copied') : common('copy')}
				</Button>
			</div>
			<pre
				dir="ltr"
				className="mt-2 rounded-ui border border-border bg-surface p-4 font-mono text-sm wrap-anywhere whitespace-pre-wrap"
			>
				{command}
			</pre>
		</figure>
	);
}
