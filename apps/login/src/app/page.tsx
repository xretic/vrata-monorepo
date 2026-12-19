// SPDX-License-Identifier: Apache-2.0
// Placeholder until the interaction pages exist (F1.1). Strings move to next-intl in F0.4,
// styles to @vrata/ui in F0.3.

export default function HomePage() {
  return (
    <main className="shell">
      <div className="panel">
        <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M7 28V13a9 9 0 0 1 18 0v15" />
          <path d="M3 28h26" />
        </svg>
        <h1>Vrata</h1>
        <p className="lead">Sign-in pages for your realms will appear here.</p>
        <p className="hint">
          Applications send people to <code>/realms/&#123;realm&#125;</code> to sign in.
        </p>
      </div>
      <footer className="footer">Vrata · open-source identity provider</footer>
    </main>
  );
}
