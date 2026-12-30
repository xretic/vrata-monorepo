// SPDX-License-Identifier: Apache-2.0
'use client';

import { BrandLogo } from '@vrata/ui';
import { createContext, use, type ReactNode } from 'react';

export interface Brand {
	readonly name: string;
	/** A `data:` URL that the contract has checked (SEC-WEB-04). */
	readonly logo?: string | undefined;
}

const BrandContext = createContext<Brand | undefined>(undefined);

export interface BrandProviderProps {
	readonly brand: Brand | undefined;
	readonly children: ReactNode;
}

export function BrandProvider({ brand, children }: BrandProviderProps) {
	return <BrandContext value={brand}>{children}</BrandContext>;
}

/** Whose page this is. Nothing on pages that belong to no organization. */
export function BrandName() {
	const brand = use(BrandContext);
	if (brand === undefined) return null;
	return (
		<p className="mb-6 flex items-center gap-3 font-medium wrap-anywhere">
			{brand.logo !== undefined && (
				// The name beside it says the same.
				<BrandLogo src={brand.logo} alt="" />
			)}
			{brand.name}
		</p>
	);
}
