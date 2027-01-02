// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { clientUpdateRequest } from '@vrata/contracts/admin';
import { Button, DoneIcon, EditIcon, UndoIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'use-intl';
import { clientResponse } from '../../../shared/api/answers';
import { bffPath, callBff } from '../../../shared/api/call-bff';
import { Failure } from '../../../shared/ui/failure';
import { useDraft } from '../model/draft-context';
import { canSave, changesOf, isDirty } from '../model/draft-store';

export interface SaveBarProps {
	readonly realm: string;
}

export function SaveBar({ realm }: SaveBarProps) {
	const t = useTranslations('application');
	const router = useRouter();
	const draft = useDraft((state) => state);
	const { saved } = draft;
	const save = useMutation({
		mutationFn: () =>
			callBff(bffPath(realm, 'clients', saved.clientId), clientResponse, {
				method: 'PUT',
				body: clientUpdateRequest.parse(changesOf(draft)),
			}),
		onSuccess: (client) => {
			draft.commit(client);
			// The list beside the page shows the name too.
			router.refresh();
		},
	});
	return (
		<>
			<p role="status" className="font-medium text-primary not-empty:mt-4">
				{draft.justSaved ? t('saved') : ''}
			</p>
			{isDirty(draft) && (
				<div className="sticky bottom-4 mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background py-3 ps-5 pe-3 shadow-floating">
					<div className="flex-1 basis-56">
						<span className="flex items-center gap-2">
							<EditIcon className="size-[18px] flex-none text-muted-foreground" />
							{t('unsaved')}
						</span>
						<Failure error={save.error} />
					</div>
					<Button
						variant="outline"
						disabled={save.isPending}
						onClick={() => {
							save.reset();
							draft.discard();
						}}
					>
						<UndoIcon className="size-[18px]" />
						{t('discard')}
					</Button>
					<Button
						disabled={save.isPending || !canSave(draft)}
						onClick={() => {
							save.mutate();
						}}
					>
						<DoneIcon className="size-5" />
						{t('save')}
					</Button>
				</div>
			)}
		</>
	);
}
