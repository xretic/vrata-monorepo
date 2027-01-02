// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

export interface ScreenProps {
	/** The way back, on a step beside the main one. */
	readonly trail?: ReactNode;
	readonly title: string;
	readonly text?: ReactNode;
	/** Moves focus to the title, so a screen reader announces a step that replaced another. */
	readonly announce?: boolean | undefined;
	readonly children?: ReactNode;
}

function focusHeading(heading: HTMLHeadingElement | null): void {
	heading?.focus();
}

/** One step: a title, at most one short text, then the task. */
export function Screen({ trail, title, text, announce = false, children }: ScreenProps) {
	return (
		<>
			{trail}
			<h1
				ref={announce ? focusHeading : undefined}
				tabIndex={-1}
				className="text-[28px]/9 outline-none md:text-[32px]/10"
			>
				{title}
			</h1>
			{text !== undefined && <p className="mt-3 text-base text-muted-foreground">{text}</p>}
			{children !== undefined && <div className="mt-8 flex flex-col gap-5">{children}</div>}
		</>
	);
}
