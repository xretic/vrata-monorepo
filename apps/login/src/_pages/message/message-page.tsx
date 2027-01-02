// SPDX-License-Identifier: Apache-2.0
'use client';

import { Button, RefreshIcon } from '@vrata/ui';
import { useTranslations } from 'use-intl';
import { GateLayout } from '../../shared/ui/gate-layout';
import { Screen } from '../../shared/ui/screen';

export interface MessagePageProps {
	readonly about: 'home' | 'notFound';
}

/** Pages that only say something: the bare address, and an unknown one. */
export function MessagePage({ about }: MessagePageProps) {
	const t = useTranslations(about);
	return (
		<GateLayout open={about === 'home' ? 'enter' : 'shut'}>
			<Screen title={t('title')} text={t('text')} />
		</GateLayout>
	);
}

export interface FailedPageProps {
	/** Finds the cause in the server's log. */
	readonly reference: string | undefined;
}

/** Says that the page failed, never why. Loading it again is safe: a page changes nothing. */
export function FailedPage({ reference }: FailedPageProps) {
	const t = useTranslations('failedPage');
	return (
		<GateLayout open="shut">
			<Screen announce title={t('title')} text={t('text')}>
				<Button
					size="lg"
					onClick={() => {
						window.location.reload();
					}}
				>
					<RefreshIcon className="size-[18px]" />
					{t('retry')}
				</Button>
				{reference !== undefined && (
					<p className="text-sm text-muted-foreground">
						{t('reference')} <span className="font-mono">{reference}</span>
					</p>
				)}
			</Screen>
		</GateLayout>
	);
}
