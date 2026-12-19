// SPDX-License-Identifier: Apache-2.0
// Component gallery for development: every @vrata/ui component in its states, on one page.
// It does not exist in production builds (404). English only: a tool for us, not a product page.

import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  FieldHint,
  Input,
  Label,
  VrataMark,
} from '@vrata/ui';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { OverlayDemos } from './overlay-demos';

export const metadata = { title: 'UI gallery · Vrata' };

function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section className="flex flex-col gap-4 border-t border-border-muted py-8">
      <h2 className="text-sm font-semibold tracking-wide text-fg-muted uppercase">{title}</h2>
      {children}
    </section>
  );
}

export default function UiGalleryPage() {
  if (process.env.NODE_ENV === 'production') notFound();

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <header className="flex items-center gap-3 pb-8">
        <VrataMark className="size-8" />
        <div>
          <h1 className="text-xl font-semibold">UI gallery</h1>
          <p className="text-sm text-fg-muted">
            Components of <code>@vrata/ui</code>. Development only.
          </p>
        </div>
      </header>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Delete client</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm">Small</Button>
          <Button size="md">Medium</Button>
          <Button size="lg">Large</Button>
        </div>
      </Section>

      <Section title="Fields">
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="demo-email">E-mail</Label>
            <Input id="demo-email" type="email" placeholder="alice@example.com" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="demo-name">Client name</Label>
            <Input
              id="demo-name"
              defaultValue="pizza shop"
              aria-invalid
              aria-describedby="demo-name-error"
            />
            <FieldHint id="demo-name-error" tone="danger">
              Use at least 3 letters and no spaces at the end.
            </FieldHint>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="demo-disabled">Client ID</Label>
            <Input id="demo-disabled" defaultValue="demo-rp" disabled />
            <FieldHint>Cannot be changed after creation.</FieldHint>
          </div>
        </div>
      </Section>

      <Section title="Alerts">
        <Alert tone="info" title="Heads up">
          Redirect URIs must match exactly.
        </Alert>
        <Alert tone="success">Settings saved.</Alert>
        <Alert tone="warning" title="Key rotation due">
          The signing key is older than 90 days.
        </Alert>
        <Alert tone="danger" title="Something went wrong">
          Try again in a minute. Reference: 7f3a9c.
        </Alert>
      </Section>

      <Section title="Card">
        <Card className="max-w-sm">
          <CardHeader>
            <CardTitle>Pizza shop</CardTitle>
            <CardDescription>Web application · confidential client</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            Users sign in with a password and a one-time code.
          </CardContent>
          <CardFooter className="justify-end">
            <Button variant="secondary" size="sm">
              Edit
            </Button>
          </CardFooter>
        </Card>
      </Section>

      <Section title="Dialog and toast">
        <OverlayDemos />
      </Section>
    </main>
  );
}
