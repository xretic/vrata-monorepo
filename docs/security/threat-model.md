# Threat model

Method: STRIDE per trust boundary, plus a list of concrete attack scenarios with their
mitigations. Review this document at the start of every phase and whenever a new external
interface is added. Mitigation IDs point to [requirements.md](requirements.md).

## Assets (what an attacker wants)

| Asset | Impact if lost |
|---|---|
| Token signing private keys | Attacker can mint tokens for any user in the realm → total compromise of every relying party. |
| KEK (key-encryption key) | Decrypts every `_enc` column: TOTP seeds, upstream IdP secrets, client secrets, signing keys. |
| Password hashes | Offline cracking; credential reuse on other sites. |
| Active sessions and refresh tokens | Account takeover without credentials. |
| Admin accounts (`system` realm) | Create clients, reset users, exfiltrate data. |
| Audit log integrity | Hides an intrusion. |
| Personal data (e-mails, names, IPs) | Privacy breach, GDPR notification duty. |

## Trust boundaries

```mermaid
flowchart LR
    internet((Internet)) -->|TB1| caddy
    caddy -->|TB2| login & idp & console
    console -->|TB3| adminapi[admin-api]
    idp & adminapi & worker -->|TB4| db[(Postgres/Valkey)]
    idp & worker -->|TB5| outbound((Upstream IdPs, Resend, webhooks))
    devs([Developers, CI, dependencies]) -->|TB6| repo[(Repo, images)]
```

## STRIDE summary

| Boundary | Spoofing | Tampering | Repudiation | Information disclosure | Denial of service | Elevation of privilege |
|---|---|---|---|---|---|---|
| TB1 internet → edge | Credential stuffing, phishing → AUTH-04, MFA, passkeys | Request smuggling → Caddy normalises, Node strict parsing | — | TLS everywhere, HSTS | Floods → rate limits, argon2 semaphore (AUTH-05) | — |
| TB2 edge → apps | Forged `X-Forwarded-*` → NET-04 | Host header injection → PROT-09 | Missing request IDs → request ID from Caddy | Verbose errors → generic error pages | Slowloris → Caddy timeouts | Next.js RCE (React2Shell class) → WEB-05, containment |
| TB3 console → admin-api | Stolen admin token → short TTL, `aud`, MFA `acr`, internal network | — | Admin actions → audit (DATA-05) | Over-broad API responses → explicit DTOs | — | Cross-realm access → per-realm permission checks, RLS (Phase 3) |
| TB4 apps → data | Shared DB creds → per-service roles (DATA-02) | Audit tampering → insert-only + hash chain | — | DB dump → hashes + envelope encryption | Connection exhaustion → pool limits | SQL injection → parameterised queries only (Drizzle), lint |
| TB5 outbound | Malicious upstream IdP → strict issuer/JWKS pinning | Upstream response tampering → TLS, ID token validation | — | SSRF to internal services → egress guard (NET-01) | Slow upstream → timeouts | — |
| TB6 supply chain | Typosquatting → review of new deps (SUP-06) | Compromised package/maintainer → release-age delay, trust policy, lockfile (SUP-01) | Unsigned images → cosign (SUP-04) | Secrets in repo → gitleaks | — | Malicious install scripts → `strictDepBuilds`, `allowBuilds` |

## Attack scenarios

| # | Scenario | Mitigations |
|---|---|---|
| A1 | **Credential stuffing** from a botnet against login. | Per-account and per-IP limits, proof of work after ten failures of an account or address, breached-password blocklist, passkeys, login alert e-mails, metrics alert. |
| A2 | **Account enumeration** via registration/reset/login differences. | Uniform responses and timing (AUTH-03); "someone tried to register" e-mail instead of an error. |
| A3 | **Authorization code interception** (malicious app on device, logs, referrer). | PKCE for all clients (PROT-02), short single-use codes (PROT-04), `Referrer-Policy: no-referrer`. |
| A4 | **Open redirect / redirect_uri manipulation** to steal codes. | Exact matching (PROT-03), internal `returnTo` allow-list (WEB-06). |
| A5 | **Mix-up attack** between several upstream IdPs or several realms. | `iss` in responses (PROT-07), check upstream `iss` (federation). |
| A6 | **CSRF / login CSRF** on interaction endpoints. | JSON-only + Origin check + SameSite (SESS-03), interaction cookie bound to `uid`. |
| A7 | **Clickjacking** of our pages (sign-in, sign-out, console). | `frame-ancestors 'none'` (WEB-01). |
| A8 | **XSS** on the login page (stealing passwords as typed). | Strict nonce CSP, no `dangerouslySetInnerHTML`, no branding, no custom JS (WEB-01, WEB-04). |
| A9 | **Refresh token theft** from a client. | Rotation with reuse detection (PROT-05); DPoP in Phase 4. |
| A10 | **JWT algorithm confusion / `kid` injection.** | Algorithm allow-list (PROT-08); `oidc-provider` and `jose` validate; `kid` looked up only in our own key set. |
| A11 | **Pre-account takeover via social login** and **nOAuth** (mutable e-mail claim). | Identity by `(provider, sub)`; no e-mail auto-linking by default (AUTH-10). |
| A12 | **E-mail account compromise → password reset.** | Reset does not bypass MFA of a confirmed account; notification e-mails; reset revokes sessions (AUTH-07). |
| A13 | **MFA bypass** through recovery or fallback flows. | Recovery of an administrator needs access to the server and removes password, factor and sessions together, so an old password alone gains nothing. Recovery codes single use with alerts; e-mail OTP optional and not phishing-resistant; step-up checks `acr`. |
| A14 | **SSRF** through client `jwks_uri`, upstream discovery, webhook URLs. | Egress guard on every outbound call (NET-01). |
| A15 | **Denial of service via argon2** (many long passwords). | Length cap and concurrency semaphore (AUTH-05), rate limits before hashing. |
| A16 | **Compromise of the Next.js login server** (framework RCE such as CVE-2025-55182 "React2Shell", Dec 2025, CVSS 10). | Login app holds no secrets and no DB access (WEB-05); read-only container; fast patching (Renovate security PRs auto-opened, 48 h SLA); still able to inject JS into the login page while compromised, so treat as critical incident. |
| A17 | **Database dump leaked** (backup, SQL injection). | Hashes for verifiable secrets, envelope encryption for recoverable ones, KEK stored apart from DB and backups. |
| A18 | **Malicious or compromised npm dependency.** | SUP-01, SUP-06, minimal dependency set in red-zone packages, Socket/osv alerts, no install scripts by default. |
| A19 | **Malicious or careless AI-generated change.** | Same review as human code; red-zone CODEOWNERS; security tests must stay green; Claude Code deny rules for secrets; never merge code nobody on the team understands. |
| A20 | **Insider/admin abuse.** | MFA for admins, audit hash chain, impersonation (Phase 3) requires reason + is visible to the user. |
| A21 | **Signing key compromise.** | Keys encrypted at rest; emergency revocation with `vrata keys revoke` (gone from the JWKS within a minute; all tokens signed by it become invalid) and a [runbook](signing-key-compromise.md). |
| A22 | **Host header / cache poisoning** of discovery documents. | Fixed issuer (PROT-09); `no-store` on dynamic responses; Caddy rejects unknown hosts. |
| A23 | **Account prepared on somebody else's address** (registered by a stranger, confirmed by the owner of the mailbox, then shared by both). | Confirming needs the password of the account; a reset of an unconfirmed account removes the stranger's password and factors (AUTH-12). |
| A24 | **Acting for another organization**: a site or a script sends a foreign organization identifier to the headless API, to create users there or sign them in. | The client's credentials decide the realm, identifiers do not; one answer for every failure (API-01). |
| A25 | **Stolen client secret of a headless site.** | Reaches one realm only, with uniform answers (AUTH-03), the limits per account (AUTH-04) and the total of the client (API-05), and no access to existing users without their credentials. The limits per address do not hold: the thief names the addresses. The secret can be rotated at once; see the residual risks for the time until then. |
| A26 | **Malicious or broken headless site** that sends false user addresses or floods the API, to lock out users of other organizations or use up argon2. | Address limits per client, a total limit per client (API-05), concurrency limit (AUTH-05). |
| A27 | **User of one organization accepted by another site** (token confusion). | An issuer and signing keys per realm, codes bound to the client (API-03); the site checks `iss` and `aud`, which the integration guide and demo-rp show. |
| A28 | **One-time token sent to a stranger's page**: somebody makes the links in e-mails lead elsewhere. | The page is an exact `https` URL that only an administrator with a second factor sets, audited with its address; no request and no event carries one; the worker reads it when it sends, within the realm (API-06). |
| A29 | **A hosted page of a site's realm, forgotten or reopened**: a second way in with other rules, or a page to phish with under our name. | One flag decides, in one place, for every address of the realm; an exact allow-list of the endpoints that stay; tests for each closed one, with other spellings (API-02). |
| A30 | **A stranger's account in the realm of the administrators** reads or changes the organization of somebody else, or makes itself a member. | An account has no rights by itself; permission is checked for the realm of the path on every request, from the database; foreign realms answer 404; tests for every route of admin-api; the database accepts only people of `system` as members, and none for `system` itself (ORG-01). An invitation counts only for the verified invited address (ORG-02). Registration is by invitation unless the operator opens it (ORG-03). |

## Residual risks (accepted for now)

- Where registration for the console is open, somebody can have our sender write to strangers in the name of an
  organization they made up: 20 invitations a day, and 500 a day from the registration form of its site, with a
  link to a page of theirs. Names with an address or close to "Vrata" are refused, which stops easy tricks only, and it can be
  the name of another company.
  What limits it: a confirmed address and a second factor, three organizations per account, ten mails an hour from
  all such organizations to an address that is not confirmed, a last line that says which site it is from, a warning in the log of the worker at the limit.
- Short names of organizations and client IDs are unique in the installation: trying one shows whether it is taken.
- An administrator who registers a wrong or hostile page for a site gives it the reset links of the users
  who open them. The audit log has the address (`client.created`, `client.updated`).
- Every site sees the passwords typed into its forms, so a break-in there exposes them, and Vrata cannot see it
  ([ADR-0023](../adr/0023-sites-use-the-api-only.md)). The integration guide says so first. A second factor limits
  what such a password is good for elsewhere in the realm.
- Until a stolen client secret is rotated, the thief can try passwords across the accounts of that realm, 100 in
  10 seconds and 100 failures an hour per account, and can register addresses (where registration is open) and
  request resets, each of which sends a mail. The audit log names the client in all of them. Refused client
  credentials are in the request log only (`401`), as at the token endpoint: nobody was authenticated.
- About ten addresses are enough to use up the total of a headless site through its public form. Sign-ins from
  where the user signed in before, codes and reset requests have totals of their own; new visitors are refused
  until the flood ends.
- One site of a realm can have reset links sent to every user of the realm, also to those who never used it, and
  they open its page. The realm is the trust boundary: put sites that do not trust each other in different ones.
- Guesses at one account share an hourly limit, whichever site or page they come through. A headless site
  that sends false addresses can therefore use up that limit for users of its own organization, as a
  botnet can; an address from which the user signed in before stays open.
- A headless site may send up to 200 sign-ins at once and so fill the queue for argon2 work of an instance:
  other organizations get a 503 with `Retry-After` until it is empty again.
- A compromised login server can phish passwords typed into it until detected. Passkeys
  reduce the blast radius; Subresource Integrity is not applicable to dynamically rendered
  pages.
- The mail provider (Resend, [ADR-0020](../adr/0020-email-through-resend.md)) sees verification and
  reset links and could use one before the user does. Links are single use and short-lived, a reset
  does not remove MFA, and the user is told about a changed password.
- Valkey loss resets rate limits; until it is back each idp instance counts in its own memory.
  Acceptable; alerting covers sudden spikes.
- A botnet with many addresses can use up the hourly number of failures of one account. After the first ten
  it has to show a proof of work for each further try, which slows it down but does not stop it: a program
  finds the number many times faster than a browser. The user can still sign in from networks where they
  signed in within the last 20 days.
- That exception shows something at the limit of 100 failures: whoever shares a network with a user and has
  caused that many failures sees whether the account signed in from there. Our own page asks for about 90 proofs
  of work for that; the form of a site, or a burst of parallel requests for a moment, gets there without them. The alternative is that strangers lock users out.
- A right password clears the failures of its account and network. Whoever shares the network and has just
  made mistakes for that account can notice that somebody signed in meanwhile.
- The headless API never asks for a proof of work, because a site has nobody to ask ([ADR-0022](../adr/0022-headless-sign-in-api.md)).
  Its limits per site, per account and per address apply. A bot that attacks a form of a site is that site's to stop.
- The list of common and breached passwords has 100 000 entries (`packages/passwords/data`), about 11 000 of them
  long enough for an account without MFA. A leaked password outside it is accepted until the optional
  online check exists (B2.10).
- Single-host deployments have no HA. Documented; cluster deployment is Phase 5.
