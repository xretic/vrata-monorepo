// SPDX-License-Identifier: Apache-2.0
'use client';

import { useMutation } from '@tanstack/react-query';
import { Button, DeleteIcon, FieldError, PictureIcon } from '@vrata/ui';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { avatarResponse } from '../../shared/api/answers';
import { callBff } from '../../shared/api/call-bff';
import { Failure } from '../../shared/ui/failure';
import { preparePicture } from './model/prepare-picture';

export interface AvatarFieldProps {
	/** Address of our own route for this picture. */
	readonly path: string;
	readonly hasPicture: boolean;
	/** What stands there now: an Avatar or an Arch. */
	readonly children: ReactNode;
	readonly onChanged?: (() => void) | undefined;
}

/** The picture of a person, an organization or an application, with the buttons to change it. */
export function AvatarField({ path, hasPicture, children, onChanged }: AvatarFieldProps) {
	const t = useTranslations('picture');
	const router = useRouter();
	const fileRef = useRef<HTMLInputElement>(null);
	const [unreadable, setUnreadable] = useState(false);
	const change = useMutation({
		mutationFn: (image: string | null) =>
			callBff(
				path,
				avatarResponse,
				image === null
					? { method: 'DELETE', body: {} }
					: { method: 'PUT', body: { image } },
			),
		onSuccess: () => {
			router.refresh();
			onChanged?.();
		},
	});
	const choose = async (chosen: File) => {
		change.reset();
		const image = await preparePicture(chosen);
		setUnreadable(image === undefined);
		if (image !== undefined) change.mutate(image);
	};
	return (
		<div>
			<div className="flex flex-wrap items-center gap-x-5 gap-y-3">
				{children}
				<div className="flex flex-wrap gap-2">
					<Button
						variant="outline"
						disabled={change.isPending}
						onClick={() => {
							fileRef.current?.click();
						}}
					>
						<PictureIcon className="size-[18px]" />
						{t('upload')}
					</Button>
					{hasPicture && (
						<Button
							variant="outline"
							disabled={change.isPending}
							onClick={() => {
								setUnreadable(false);
								change.mutate(null);
							}}
						>
							<DeleteIcon className="size-[18px]" />
							{t('remove')}
						</Button>
					)}
				</div>
				<input
					ref={fileRef}
					type="file"
					accept="image/png,image/jpeg,image/webp"
					aria-label={t('upload')}
					hidden
					onChange={(event) => {
						const [chosen] = event.target.files ?? [];
						// The same file again is a change too.
						event.target.value = '';
						if (chosen !== undefined) void choose(chosen);
					}}
				/>
			</div>
			<div className="mt-2">
				{unreadable ? (
					<FieldError>{t('unreadable')}</FieldError>
				) : change.error === null ? (
					<p className="text-sm text-muted-foreground">{t('hint')}</p>
				) : (
					<Failure error={change.error} />
				)}
			</div>
		</div>
	);
}
