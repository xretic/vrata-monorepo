// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

export interface ScreenProps {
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
export function Screen({ title, text, announce = false, children }: ScreenProps) {
  return (
    <>
      <h1
        ref={announce ? focusHeading : undefined}
        tabIndex={-1}
        className="outline-none md:text-[34px]/10"
      >
        {title}
      </h1>
      {text !== undefined && <p className="mt-3 text-muted-foreground">{text}</p>}
      {children !== undefined && <div className="mt-7 flex flex-col gap-5">{children}</div>}
    </>
  );
}
