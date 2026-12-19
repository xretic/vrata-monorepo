// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'react';

/**
 * The Vrata mark: a gate ("vrata") drawn as an arch on a threshold. Decorative by default;
 * pass `aria-label` (and it gets role="img") when the mark is the only name on the page.
 */
export function VrataMark({ 'aria-label': label, ...props }: ComponentProps<'svg'>) {
  const a11y =
    label === undefined
      ? ({ 'aria-hidden': true } as const)
      : ({ role: 'img', 'aria-label': label } as const);
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...a11y}
      {...props}
    >
      <path d="M8 27V14a8 8 0 0 1 16 0v13" />
      <path d="M13.5 27v-7.5a2.5 2.5 0 0 1 5 0V27" />
      <path d="M4 27h24" />
    </svg>
  );
}
