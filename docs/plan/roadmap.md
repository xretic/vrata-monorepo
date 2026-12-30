# Roadmap

Five phases. Each phase ends with a **gate**: a list of checks that must pass before the next
phase starts. Never skip a gate to "save time": unfinished security work compounds.

Detailed task lists: [backend.md](backend.md), [frontend.md](frontend.md). How we
work: [team-workflow.md](team-workflow.md). **Order of steps and what to do next:
[execution.md](execution.md).** What "enterprise-ready" means and where each part is built:
[enterprise readiness](../architecture/enterprise-readiness.md).

**Estimates** assume two people working part-time (~10–15 focused hours per week each). They are
ranges, not promises, and are recalibrated after the first two phases.

```mermaid
gantt
    dateFormat YYYY-MM-DD
    axisFormat %b %Y
    section Foundation
    Phase 0 Foundation            :p0, 2026-12-14, 3w
    section MVP
    Phase 1 OIDC MVP              :p1, after p0, 10w
    section Growth
    Phase 2 Social login and MFA  :p2, after p1, 9w
    Phase 3 Console and realms    :p3, after p2, 10w
    section Enterprise
    Phase 4 Enterprise features   :p4, after p3, 16w
    Phase 5 Hardening for 1.0     :p5, after p4, 8w
```

## Phase 0 — Foundation (≈ 2–3 weeks)

**Goal:** an empty but production-shaped repository: everything builds, lints, tests, runs in
Docker, and CI enforces the rules from day one.

**Gate 0**
- [ ] `pnpm install && pnpm build && pnpm test && pnpm lint` green locally and in CI.
- [ ] `pnpm docker:up` starts every service healthy; `https://auth.localhost` shows the login app placeholder over valid local TLS.
- [ ] CodeQL, gitleaks, osv-scanner, zizmor, dependency-cruiser run on every PR.
- [ ] Renovate's onboarding PR merged: every base image pinned by digest (GitHub Actions are pinned by SHA already, and zizmor enforces it).
- [ ] Branch protection on `main`: PR required, CI required, CODEOWNERS required, signed commits.
- [ ] A newcomer has run the whole stack from the documentation alone and merged one PR.

## Phase 1 — MVP: a working OpenID Provider (≈ 8–10 weeks)

**Goal:** a relying party can sign users in with authorization code + PKCE, get ID/access/
refresh tokens, refresh with rotation, and log out. Users can register, verify e-mail and
reset their password. Admins sign in to a minimal console with TOTP and manage clients and
users. A site can also keep its own forms and call Vrata from its backend
([ADR-0022](../adr/0022-headless-sign-in-api.md)).

**Out of scope:** social login, passkeys, theming beyond logo/colors, editing realm settings in the
console, except the logo and colour of the sign-in pages (realms can be created through the admin API,
B1.27).

**Gate 1**
- [ ] Every `SEC-*` rule marked [P1] has a passing test (`pnpm test -t SEC-`).
- [ ] Playwright e2e: register → verify → login via demo-rp → refresh → logout; admin login with TOTP → create client → client works.
- [ ] The same user journey through the headless API; a site cannot act for another realm (SEC-API-01).
- [ ] OWASP ZAP baseline scan: no high or medium findings.
- [ ] Threat model reviewed and updated.
- [ ] Release `v0.1.0-alpha` with signed images.

## Phase 2 — Social login, MFA, account portal (≈ 7–9 weeks)

**Goal:** "Sign in with Google/GitHub/Microsoft" (Apple when a developer account is
available) and any generic OIDC provider; passkeys (as second factor and passwordless), TOTP,
recovery codes for all realms; step-up authentication; self-service account pages.

**Gate 2**
- [ ] All [P2] `SEC-*` tests pass.
- [ ] e2e with a WebAuthn virtual authenticator (enroll, sign in, passwordless).
- [ ] e2e social login against a mock upstream (a second Vrata realm acting as upstream IdP).
- [ ] OpenID Conformance Suite: Basic OP and Config OP test plans pass in CI.
- [ ] Release `v0.2.0-beta`.

## Phase 3 — Admin console and multi-realm platform (≈ 8–10 weeks)

**Goal:** create and configure realms from the console; RBAC and claim mapping; branding with
live preview; per-realm e-mail templates; webhooks; audit search and export; back-channel
logout; config-as-code (`vrata plan` / `vrata apply`).

**Gate 3**
- [ ] Row-level security enabled and tested with a cross-realm leakage test suite.
- [ ] Config-as-code round trip: export → apply on an empty instance → identical behaviour.
- [ ] Webhook SSRF tests (private IPs, DNS rebinding, redirects) pass.
- [ ] External review of Phase 1–3 security-critical code by someone outside the team (a friend from the security community, or a paid review if budget allows).
- [ ] Release `v0.3.0`.

## Phase 4 — Enterprise and differentiators (ongoing, pick by demand)

Organizations (B2B) with self-service SSO setup, SAML 2.0, SCIM 2.0, LDAP federation,
sandboxed TypeScript actions, Keycloak import, Token Exchange (RFC 8693), Device
Authorization Grant (RFC 8628), DPoP + PAR + FAPI 2.0 profile, OAuth for AI agents and MCP
servers, adaptive (risk-based) MFA, optional OpenFGA integration, visual flow builder.

Each item gets its own mini-plan and ADR before work starts.

## Phase 5 — Hardening for 1.0 (≈ 6–8 weeks)

External penetration test; OpenID Foundation certification; Helm chart and HA guide; KMS key
provider; backup/restore drills; load tests with published numbers; documentation site;
security.txt and coordinated disclosure process tested end to end.

**Gate 5 = 1.0**
- [ ] Pentest findings high/critical fixed and retested.
- [ ] OpenID certification published.
- [ ] Upgrade path from 0.x documented and tested.
