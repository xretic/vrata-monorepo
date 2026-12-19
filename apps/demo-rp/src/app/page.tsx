// SPDX-License-Identifier: Apache-2.0
// Demo relying party: looks like an ordinary third-party app that offers "Sign in with Vrata".
// The button starts the code + PKCE flow once it exists (F1.15). English only: it is an
// integration example, not a product page.

import { Button, VrataMark } from '@vrata/ui';

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="border-b border-border-muted">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
          <span className="flex items-center gap-2 text-[15px] font-semibold">
            <span
              aria-hidden="true"
              className="grid size-7 place-items-center rounded-ui bg-fg text-xs font-bold text-surface"
            >
              D
            </span>
            Demo app
          </span>
          <span className="text-[13px] text-fg-muted">Example relying party</span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-16">
        <p className="text-sm font-medium text-fg-muted">Integration example</p>
        <h1 className="mt-3 max-w-xl text-4xl leading-[1.1] font-semibold tracking-[-0.02em] sm:text-5xl">
          An app that lets Vrata handle sign-in.
        </h1>
        <p className="mt-5 max-w-lg text-lg text-fg-muted">
          It never sees a password. It sends people to Vrata and gets back a signed answer about who
          they are.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button size="lg" disabled aria-describedby="sign-in-soon">
            <VrataMark />
            Sign in with Vrata
          </Button>
          <span id="sign-in-soon" className="text-sm text-fg-muted">
            Arrives with the first sign-in flow.
          </span>
        </div>
      </main>

      <footer className="border-t border-border-muted">
        <div className="mx-auto max-w-5xl px-6 py-5 text-xs text-fg-muted">
          Development and tests only. Never deployed to production.
        </div>
      </footer>
    </div>
  );
}
