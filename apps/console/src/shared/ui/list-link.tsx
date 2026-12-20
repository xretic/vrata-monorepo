// SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export interface ListLinkProps {
  readonly href: string;
  /** An avatar or an icon tile. Decoration. */
  readonly picture?: ReactNode;
  readonly children: ReactNode;
}

/** A row of the list beside the page; marks the one that is open. */
export function ListLink({ href, picture, children }: ListLinkProps) {
  const current = usePathname() === href;
  return (
    <li>
      <Link
        href={href}
        aria-current={current ? 'page' : undefined}
        className="flex min-h-11 items-center gap-3 rounded-ui px-3 py-2.5 wrap-anywhere hover:bg-muted aria-[current]:bg-muted aria-[current]:font-medium"
      >
        {picture}
        <span className="flex min-w-0 flex-1 flex-col">{children}</span>
      </Link>
    </li>
  );
}
