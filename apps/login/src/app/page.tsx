// SPDX-License-Identifier: Apache-2.0
// The bare auth host (https://auth.example.com/). People land here only by typing the address;
// applications always send them to /realms/{realm}/…. Strings move to next-intl in F0.4.

import { Card, CardContent, CardDescription, CardHeader, CardTitle, VrataMark } from '@vrata/ui';

export default function HomePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center px-4 pt-[12vh] pb-10">
      <VrataMark className="size-12 text-fg" />
      <h1 className="mt-6 text-center text-2xl font-light tracking-[-0.01em]">
        Vrata sign-in service
      </h1>

      <Card className="mt-6 w-full max-w-sm">
        <CardHeader>
          <CardTitle>Looking for a sign-in page?</CardTitle>
          <CardDescription>
            Open the application you want to use and choose to sign in. It brings you to the right
            page here.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <p className="rounded-ui border border-border-muted bg-subtle px-3 py-2 text-[13px] text-fg-muted">
            Sign-in pages live at <code className="text-fg">/realms/&#123;realm&#125;</code>
          </p>
        </CardContent>
      </Card>

      <footer className="mt-auto pt-10 text-xs text-fg-muted">
        Vrata · open-source identity provider
      </footer>
    </main>
  );
}
