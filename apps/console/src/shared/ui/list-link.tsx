// SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export interface ListLinkProps {
  readonly href: string;
  readonly children: ReactNode;
}

/** A row of the list beside the page; marks the one that is open. */
export function ListLink({ href, children }: ListLinkProps) {
  const current = usePathname() === href;
  return (
    <li>
      <Link
        href={href}
        aria-current={current ? 'page' : undefined}
        className="flex min-h-11 flex-col rounded-ui px-3 py-2.5 wrap-anywhere hover:bg-muted aria-[current]:bg-muted aria-[current]:font-medium"
      >
        {children}
      </Link>
    </li>
  );
}
