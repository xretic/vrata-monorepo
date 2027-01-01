// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { brandColor, type RealmBrandingRequest } from '@vrata/contracts/branding';
import { BrandLogo, Button, Field, Input } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { realmBrandingResponse } from '../../../shared/api/answers';
import { bffPath, callBff } from '../../../shared/api/call-bff';
import { Failure } from '../../../shared/ui/failure';
import { readLogo } from '../model/read-logo';

export interface EditBrandingProps {
	readonly realm: string;
	readonly branding: RealmBrandingRequest;
	readonly readOnly: boolean;
}

/** `primary` of the light theme: what the pages have without a colour of their own. */
const DEFAULT_COLOR = '#14533f';

export function EditBranding({ realm, branding, readOnly }: EditBrandingProps) {
	const t = useTranslations('appearance');
	const router = useRouter();
	const [saved, setSaved] = useState(branding);
	const [draft, setDraft] = useState(branding);
	const [logoProblem, setLogoProblem] = useState<'logoTooLarge' | 'logoNotPicture'>();
	const save = useMutation({
		mutationFn: () =>
			callBff(bffPath(realm, 'branding'), realmBrandingResponse, {
				method: 'PUT',
				body: draft,
			}),
		onSuccess: (stored) => {
			setSaved(stored);
			setDraft(stored);
			router.refresh();
		},
	});
	const edit = (change: Partial<RealmBrandingRequest>) => {
		save.reset();
		setDraft({ ...draft, ...change });
	};
	const choose = async (file: File | undefined) => {
		if (file === undefined) return;
		const result = await readLogo(file);
		setLogoProblem(result.ok ? undefined : result.reason);
		if (result.ok) edit({ logo: result.logo });
	};
	const colorOk = draft.primaryColor === null || brandColor.safeParse(draft.primaryColor).success;
	const dirty = draft.logo !== saved.logo || draft.primaryColor !== saved.primaryColor;
	return (
		<form
			className="mt-8 flex max-w-xl flex-col gap-8"
			onSubmit={(event) => {
				event.preventDefault();
				if (dirty && colorOk && !save.isPending) save.mutate();
			}}
		>
			<div className="flex flex-col gap-3">
				{draft.logo === null ? (
					<p className="text-muted-foreground">{t('noLogo')}</p>
				) : (
					<BrandLogo src={draft.logo} alt={t('logoAlt')} className="self-start" />
				)}
				{!readOnly && (
					<>
						<Field
							label={t('logo')}
							hint={t('logoHint')}
							error={logoProblem === undefined ? undefined : t(logoProblem)}
						>
							{(control) => (
								<Input
									{...control}
									type="file"
									accept="image/png,image/jpeg,image/webp"
									className="py-2"
									onChange={(event) => {
										void choose(event.target.files?.[0]);
									}}
								/>
							)}
						</Field>
						{draft.logo !== null && (
							<Button
								variant="link"
								className="self-start"
								onClick={() => {
									edit({ logo: null });
								}}
							>
								{t('removeLogo')}
							</Button>
						)}
					</>
				)}
			</div>
			<div className="flex flex-col gap-3">
				<Field
					label={t('color')}
					hint={t('colorHint')}
					error={colorOk ? undefined : t('colorTooLight')}
				>
					{(control) => (
						<Input
							{...control}
							type="color"
							disabled={readOnly}
							className="max-w-24 p-1"
							value={draft.primaryColor ?? DEFAULT_COLOR}
							onChange={(event) => {
								edit({ primaryColor: event.target.value.toLowerCase() });
							}}
						/>
					)}
				</Field>
				{!readOnly && draft.primaryColor !== null && (
					<Button
						variant="link"
						className="self-start"
						onClick={() => {
							edit({ primaryColor: null });
						}}
					>
						{t('defaultColor')}
					</Button>
				)}
			</div>
			{!readOnly && (
				<Button
					type="submit"
					className="self-start"
					disabled={!dirty || !colorOk || save.isPending}
				>
					{t('save')}
				</Button>
			)}
			<p role="status" className="font-medium text-primary">
				{save.isSuccess ? t('saved') : ''}
			</p>
			<Failure error={save.error} />
		</form>
	);
}
