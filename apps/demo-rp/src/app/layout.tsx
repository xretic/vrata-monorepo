// SPDX-License-Identifier: Apache-2.0
import { ApplicationsIcon } from '@vrata/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = { title: 'Vrata demo app', robots: { index: false } };

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
	// Every page is made for its request: the CSP allows only scripts with this request's nonce.
	await connection();
	return (
		<html lang="en">
			<body>
				<div className="flex min-h-dvh flex-col bg-canvas">
					<header className="border-b border-border bg-background px-5 py-3">
						<Link
							href="/"
							className="inline-flex min-h-10 items-center gap-2.5 font-semibold"
						>
							<ApplicationsIcon className="size-5 text-primary" weight="fill" />
							Demo site
						</Link>
					</header>
					<main className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-16">{children}</main>
				</div>
			</body>
		</html>
	);
}
