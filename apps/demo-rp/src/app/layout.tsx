// SPDX-License-Identifier: Apache-2.0
import type { Metadata } from 'next';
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
        <main className="mx-auto flex max-w-2xl flex-col gap-6 px-5 py-12">{children}</main>
      </body>
    </html>
  );
}
