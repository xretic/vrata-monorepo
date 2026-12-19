// SPDX-License-Identifier: Apache-2.0
// Placeholder until sign-in (F1.9) and the console layout (F1.10) exist. Strings move to
// next-intl in F0.4, styles to @vrata/ui in F0.3.

export default function HomePage() {
  return (
    <main className="shell">
      <div className="panel">
        <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M7 28V13a9 9 0 0 1 18 0v15" />
          <path d="M3 28h26" />
        </svg>
        <h1>Vrata Console</h1>
        <p className="lead">Manage realms, applications and users.</p>
        <p className="hint">
          Administrators will sign in here with a password and a one-time code.
        </p>
      </div>
      <footer className="footer">Vrata · open-source identity provider</footer>
    </main>
  );
}
