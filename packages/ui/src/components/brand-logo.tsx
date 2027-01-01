// SPDX-License-Identifier: Apache-2.0
import { cn } from '../lib/cn.js';

export interface BrandLogoProps {
	/** A `data:` URL that `brandLogo` of @vrata/contracts has checked (SEC-WEB-04). */
	readonly src: string;
	/** Empty when the name stands beside it. */
	readonly alt: string;
	readonly className?: string | undefined;
}

/** The logo of an organization, in the same box on every page, whatever its size. */
export function BrandLogo({ src, alt, className }: BrandLogoProps) {
	return (
		<img
			src={src}
			alt={alt}
			className={cn('max-h-12 max-w-40 flex-none object-contain', className)}
		/>
	);
}
