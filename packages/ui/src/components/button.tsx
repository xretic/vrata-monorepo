// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

type ButtonVariant = 'default' | 'outline' | 'destructive' | 'link';
type ButtonSize = 'default' | 'lg';

const BASE =
	'inline-flex items-center justify-center gap-2 rounded-ui border text-center font-medium transition-colors duration-150 disabled:cursor-default disabled:opacity-45 motion-reduce:transition-none';

const VARIANTS: Record<ButtonVariant, string> = {
	default:
		'border-transparent bg-primary px-4 text-primary-foreground shadow-raised not-disabled:hover:bg-primary-hover',
	outline:
		'border-border bg-background px-4 text-foreground shadow-raised not-disabled:hover:border-input not-disabled:hover:bg-surface',
	destructive:
		'border-transparent bg-destructive px-4 text-background shadow-raised not-disabled:hover:brightness-110',
	// The negative margin lines the text up with the column; a finger still gets 44 px.
	link: '-mx-2.5 border-transparent px-2.5 text-foreground not-disabled:hover:bg-muted',
};

const SIZES: Record<ButtonSize, string> = {
	/** 44 px for a finger, 40 px beside a mouse. */
	default: 'min-h-11 py-2 pointer-fine:min-h-10',
	lg: 'min-h-12 py-2 text-base',
};

export interface ButtonStyle {
	readonly variant?: ButtonVariant | undefined;
	readonly size?: ButtonSize | undefined;
	readonly className?: string | undefined;
}

/** The button look as a class string, for links that must look like buttons. */
export function buttonClasses({
	variant = 'default',
	size = 'default',
	className,
}: ButtonStyle = {}): string {
	return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

export type ButtonProps = Omit<ComponentProps<'button'>, 'className' | 'type'> &
	ButtonStyle & {
		/** "button" unless set, so a button never submits a form by accident. */
		readonly type?: 'button' | 'submit' | undefined;
	};

export function Button({ variant, size, className, type = 'button', ...props }: ButtonProps) {
	const classes = buttonClasses({ variant, size, className });
	return type === 'submit' ? (
		<button type="submit" className={classes} {...props} />
	) : (
		<button type="button" className={classes} {...props} />
	);
}
