// SPDX-License-Identifier: Apache-2.0
// Every screen with a stand-in for the idp, for `pnpm dev` only. Anywhere else it is a 404, and
// the import inside the branch keeps the stand-in out of the production build.
import { notFound } from 'next/navigation';

export default async function Page({ params }: { readonly params: Promise<{ screen: string }> }) {
  if (process.env.NODE_ENV === 'development') {
    const { parsePreviewScreen, PreviewPage } = await import('../../../_app/preview');
    const screen = parsePreviewScreen((await params).screen);
    if (screen !== undefined) return <PreviewPage key={screen} screen={screen} />;
  }
  notFound();
}
