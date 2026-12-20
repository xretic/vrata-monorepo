// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';
import { SeparatorIcon } from '../icons.js';

export interface BreadcrumbProps {
  /** Names the trail for screen readers, in the user's language. */
  readonly label: string;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}

/** Where this page is. The parts are those of shadcn/ui; this one also holds the list. */
export function Breadcrumb({ label, className, children }: BreadcrumbProps) {
  return (
    <nav aria-label={label} className={className}>
      <ol className="flex items-center gap-x-2 text-sm text-muted-foreground">{children}</ol>
    </nav>
  );
}

export interface BreadcrumbPartProps {
  readonly children: ReactNode;
}

/** The trail is always one line: the name of the open page gives way. */
export function BreadcrumbItem({ children }: BreadcrumbPartProps) {
  return (
    <li className="inline-flex min-h-11 flex-none items-center has-aria-[current]:min-w-0 has-aria-[current]:flex-initial">
      {children}
    </li>
  );
}

/** For the link to a page above: the app's own router link, or a button where there is no address. */
export const breadcrumbLinkClasses =
  'inline-flex min-h-11 items-center rounded-ui underline-offset-4 hover:text-foreground hover:underline';

/** The page that is open: the last part, and not a link. A long name is cut; the title has it all. */
export function BreadcrumbPage({ children }: BreadcrumbPartProps) {
  return (
    <span aria-current="page" className="truncate text-foreground">
      {children}
    </span>
  );
}

export function BreadcrumbSeparator() {
  return (
    <li aria-hidden="true" className="flex-none">
      <SeparatorIcon className="size-4" />
    </li>
  );
}
