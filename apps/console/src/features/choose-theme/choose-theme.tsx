// SPDX-License-Identifier: Apache-2.0
'use client';

import {
	DarkIcon,
	LightIcon,
	savePreference,
	SystemIcon,
	THEME_COOKIE,
	THEMES,
	type Icon,
	type Theme,
} from '@vrata/ui';
import { useTranslations } from 'use-intl';

const PICTURES: Readonly<Record<Theme, Icon>> = {
	system: SystemIcon,
	light: LightIcon,
	dark: DarkIcon,
};

export interface ChooseThemeProps {
	readonly current: Theme;
	/** Shows the names too, where there is room for them. */
	readonly named?: boolean | undefined;
}

/** Three buttons in one frame. Saves the choice and reloads, so the server renders it. */
export function ChooseTheme({ current, named = false }: ChooseThemeProps) {
	const t = useTranslations('common');
	return (
		<div
			role="group"
			aria-label={t('theme')}
			className="grid grid-cols-3 gap-1 rounded-ui bg-muted p-1"
		>
			{THEMES.map((theme) => {
				const Picture = PICTURES[theme];
				return (
					<button
						key={theme}
						type="button"
						aria-pressed={theme === current}
						title={named ? undefined : t(`themes.${theme}`)}
						className="flex min-h-9 items-center justify-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
						onClick={() => {
							savePreference(THEME_COOKIE, theme);
						}}
					>
						<Picture
							className="size-[18px]"
							weight={theme === current ? 'fill' : 'regular'}
						/>
						<span className={named ? 'max-sm:sr-only' : 'sr-only'}>
							{t(`themes.${theme}`)}
						</span>
					</button>
				);
			})}
		</div>
	);
}
