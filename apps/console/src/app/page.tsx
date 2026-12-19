// SPDX-License-Identifier: Apache-2.0
// Console start page. The button starts the BFF sign-in once it exists (F1.9): the console
// redirects to the idp's system realm, so it never shows a password field of its own.
// Strings move to next-intl in F0.4.

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  VrataMark,
} from '@vrata/ui';

export default function HomePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center px-4 pt-[12vh] pb-10">
      <VrataMark className="size-12 text-fg" />
      <h1 className="mt-6 text-center text-2xl font-light tracking-[-0.01em]">
        Sign in to Vrata Console
      </h1>

      <Card className="mt-6 w-full max-w-sm">
        <CardHeader>
          <CardTitle>Administrators only</CardTitle>
          <CardDescription>
            Manage realms, applications and users. You sign in with your password and a one-time
            code from your authenticator app.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button fullWidth size="lg" disabled aria-describedby="sign-in-soon">
            Continue to sign in
          </Button>
          <p id="sign-in-soon" className="mt-2 text-center text-[13px] text-fg-muted">
            Sign-in is not available yet.
          </p>
        </CardContent>
        <CardFooter className="justify-center">
          No account? Ask the owner of this Vrata installation.
        </CardFooter>
      </Card>

      <footer className="mt-auto pt-10 text-xs text-fg-muted">
        Vrata · open-source identity provider
      </footer>
    </main>
  );
}
