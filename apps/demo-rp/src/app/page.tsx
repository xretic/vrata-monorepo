// SPDX-License-Identifier: Apache-2.0
// Placeholder until "Sign in with Vrata" exists (F1.15). This app stays English-only: it is an
// integration example, not a product page.

export default function HomePage() {
  return (
    <main className="shell">
      <div className="panel">
        <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="5" y="5" width="22" height="22" rx="6" />
          <path d="M11 16h10" />
        </svg>
        <h1>Demo app</h1>
        <p className="lead">An example application that trusts Vrata to sign people in.</p>
        <p className="hint">
          The <strong>Sign in with Vrata</strong> button arrives with the first sign-in flow.
        </p>
      </div>
      <footer className="footer">Example relying party · development only</footer>
    </main>
  );
}
