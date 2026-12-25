# Enterprise readiness

What "enterprise-ready" means for Vrata, which part of the design delivers each property, and
which decisions must be made early because they are expensive to retrofit. Use it as a
checklist when planning a phase and when a customer's security questionnaire arrives.

Everything below is a **design target**, not a claim about the current code: Vrata is pre-alpha,
and most of this is planned for later phases (see the [roadmap](../plan/roadmap.md)). What exists is
in [the plan](../plan/backend.md), and in the column "State" where a table has one. A row is "done"
only when its task is merged and its acceptance criteria hold.

## The eight pillars

| # | Pillar | The question an enterprise asks |
|---|---|---|
| 1 | Security and trust | Can we trust it with every login in the company? |
| 2 | Compliance and audit | Can we prove who did what, and meet GDPR / SOC 2 / ISO 27001 controls? |
| 3 | Availability and scale | Will sign-in keep working under load and during failures and upgrades? |
| 4 | Operability | Can our ops team run, observe, back up and upgrade it? |
| 5 | Integration and extensibility | Does it fit our apps, directories, automation and tooling? |
| 6 | Tenancy and administration | Can many teams, products or customers share it safely? |
| 7 | Lifecycle and support | How long is a version supported, and what notice do we get before changes? |
| 8 | Commercial | Can we buy support, enterprise features and legal terms? |

## Non-functional targets

Targets for the **reference HA deployment** (below). They are hypotheses until the load tests
in B5.6 confirm or correct them; publish the measured numbers, not these.

| Property | Target | Verified by |
|---|---|---|
| Availability of sign-in and token endpoints | 99.9 % monthly | SLO dashboard (B5.9) |
| Token endpoint latency (refresh, client credentials) | p95 < 150 ms | k6 (B5.6) |
| Password sign-in (incl. argon2id) | p95 < 600 ms at 70 % CPU | k6 (B5.6) |
| Throughput per idp replica (4 vCPU) | ≥ 50 password sign-ins/s, ≥ 1000 token refreshes/s | k6 (B5.6) |
| Users per realm | ≥ 1 million | seeded load test (B5.6) |
| Realms per instance | ≥ 1000 | provider cache test (B3.1) |
| Recovery point objective (RPO) | ≤ 5 min with WAL archiving | restore test (B5.5) |
| Recovery time objective (RTO) | ≤ 1 h from backup | restore test (B5.5) |
| Event delivery lag (outbox) | p95 < 5 s | outbox metrics (B1.25) |
| Upgrade | zero downtime between adjacent minor releases | upgrade test (B5.7) |

## Capability matrix

`core` = Apache-2.0, `ee` = candidate for the Vrata Enterprise License (decided per feature by
ADR, see the [licensing policy](../legal/licensing.md)).

### 1. Security and trust

| Capability | Edition | Where | Task |
|---|---|---|---|
| Certified protocol core (`oidc-provider`), PKCE, no implicit flow | core | [ADR-0005](../adr/0005-oidc-provider.md) | B1.6–B1.10, B2.12, B5.2 |
| Threat model and testable security rules (`SEC-*`) | core | [threat model](../security/threat-model.md), [requirements](../security/requirements.md) | every phase gate |
| Encryption at rest, key rotation, KMS/Vault key providers | core | [cryptography](../security/cryptography.md), `keys.provider@1` | B1.1, B1.8, B5.3 |
| Phishing-resistant MFA (passkeys), step-up, adaptive MFA | core / adaptive: ADR | [mfa.md](mfa.md) | B2.5–B2.7, B4.11 |
| Brute-force and credential-stuffing defences | core | SEC-AUTH-04/05 | B1.12, B2.10 |
| Supply chain: signed images, SBOM, provenance, pinned actions | core | [supply chain](../security/supply-chain.md) | B0.7, B1.24 |
| External pentest, coordinated disclosure | core | [SECURITY.md](../../SECURITY.md) | B5.1 |
| FIPS-validated builds | ee candidate | — | after 1.0 |

### 2. Compliance and audit

| Capability | Edition | Where | Task |
|---|---|---|---|
| Tamper-evident audit log (hash chain) for every auth outcome and admin write | core | [data-model](data-model.md#audit-hash-chain) | B1.4 |
| Audit search and export (OTLP, syslog, HTTP) | core | [ADR-0017](../adr/0017-domain-events-outbox.md) subscribers | B3.7 |
| GDPR: export and delete own data | core | SEC-DATA-06 | B2.8 |
| Retention policies per realm (audit, sessions, inactive users) | core | — | **B3.12 (new)** |
| Compliance pack: SOC 2 / ISO 27001 control mapping, security whitepaper, DPA template | docs | — | **B5.10 (new)** |
| Long-term archival to WORM storage, compliance reports | ee candidate | `events.subscriber@1` | Phase 4 |

### 3. Availability and scale

| Capability | Edition | Where | Task |
|---|---|---|---|
| Stateless services, horizontal scaling | core | [deployment](deployment.md#scaling) | B0.4 |
| Graceful degradation (argon2 semaphore → 503 + `Retry-After`) | core | SEC-AUTH-05 | B1.12 |
| Zero-downtime upgrades (expand → migrate → contract) | core | [ADR-0016](../adr/0016-versioning-and-support.md) | B5.7 |
| Helm chart, HA guide, PodDisruptionBudgets, NetworkPolicies | core | — | B5.4 |
| Published sizing guide from load tests | core | — | B5.6 |
| Multi-region active-active | not planned | — | revisit on demand |

### 4. Operability

| Capability | Edition | Where | Task |
|---|---|---|---|
| Structured logs with redaction, traces, metrics (OpenTelemetry) | core | [deployment](deployment.md#observability) | B0.3 |
| Health, readiness, metrics on internal listeners only | core | SEC-NET-02 | B0.4 |
| SLO dashboards and alert rules as code | core | — | **B5.9 (new)** |
| Backups, PITR, monthly restore test | core | [deployment](deployment.md#database-operations) | B5.5 |
| Validated configuration, secrets from files | core | SEC-DATA-04 | B0.2 |
| Upgrade test in CI (previous release → current) | core | ADR-0016 | **B5.7 (new)** |

### 5. Integration and extensibility

| Capability | Edition | Where | Task |
|---|---|---|---|
| Versioned admin API (`/v1`) with OpenAPI and capability discovery | core | ADR-0016 | B1.20 |
| Versioned event catalog, webhooks with signatures and retries | core | ADR-0017 | B1.25, B3.6 |
| Config-as-code (`vrata plan/apply`) | core | — | B3.10 |
| Service accounts, `private_key_jwt` | core | — | B3.9 |
| Social and generic OIDC federation | core | [federation](federation.md) | B2.2–B2.4 |
| SAML 2.0, SCIM 2.0, LDAP/AD | ADR per feature | `identity.connector@1` | B4.3–B4.5 |
| Sandboxed TypeScript actions | ADR | separate `actions-runner` | B4.6 |
| Keycloak import | core | [licensing policy](../legal/licensing.md) | B4.7 |
| Token Exchange, DPoP, PAR, FAPI 2.0, device flow | ADR per feature | — | B4.8–B4.10 |
| Typed extension points for enterprise modules | core seam | [ADR-0014](../adr/0014-extension-points.md) | **B0.9 (new)** |

### 6. Tenancy and administration

| Capability | Edition | Where | Task |
|---|---|---|---|
| Realms in URLs and schema from day one | core | [ADR-0010](../adr/0010-realms-from-day-one.md) | B1.2 |
| Row-level security per realm | core | [data-model](data-model.md#database-roles) | B3.2 |
| RBAC: realm roles, client roles, groups, claim mappers | core | — | B3.3 |
| Organizations (B2B), self-service SSO setup | ADR | — | B4.1, B4.2 |
| Delegated fine-grained admin across many realms | ee candidate | `admin.authorization@1` | Phase 4 |
| Branding and per-realm e-mail templates | core | — | B3.4, B3.5 |

### 7. Lifecycle and support

| Capability | Edition | Where | Task |
|---|---|---|---|
| SemVer, public contract list, deprecation policy | core | ADR-0016 | from first release |
| Supported upgrade path (two previous minors) | core | ADR-0016 | B5.7 |
| LTS releases with 24-month backports | ee (subscription) | ADR-0016 | **B5.8 (new)** |

### 8. Commercial

| Capability | Edition | Where | Task |
|---|---|---|---|
| Open-core licensing, trademark policy | — | [ADR-0012](../adr/0012-license.md) | done (docs) |
| Offline signed license keys, entitlements, license state in console | ee | [ADR-0015](../adr/0015-license-keys.md) | **B4.0 (new)** |
| Enterprise images built from `ee/apps/*` | ee | ADR-0014 | **B4.0 (new)** |
| Support SLAs, LTS, legal terms | business | [licensing policy](../legal/licensing.md) | before first sale |

## Decisions that are expensive to retrofit

Each must hold from the first line of code. If a task would break one, stop and write an ADR.

| Decision | Why it is expensive later | Recorded in |
|---|---|---|
| `realm_id` on every tenant-owned table, issuer per realm | data migration of every table and every token | ADR-0010 |
| Composition root (`bootstrap.ts` / `main.ts`) in every app | refactoring red-zone start-up code | ADR-0014 |
| Admin API under `/v1`, OpenAPI from Zod | every client breaks when versioning is added | ADR-0016 |
| Outbox for side effects, versioned events | lost e-mails/webhooks; integrations depend on event shape | ADR-0017 |
| UUIDv7 IDs, `timestamptz` UTC, injected clock | data migration; untestable time logic | [data-model](data-model.md#conventions) |
| Envelope encryption with key IDs | re-encrypting all secrets | ADR-0011 |
| Expand/contract migrations | downtime for every customer upgrade | ADR-0016 |
| Every Valkey key prefixed `vrata:` | ACL failures, key collisions in shared Valkey | [data-model](data-model.md#valkey-keys) |
| i18n from the first page (`en`, `de`, `fr`, `cs`, `uk`) | rewriting every UI string | frontend F0.4 |
| SPDX headers and the core/ee boundary | relicensing audits of every file | ADR-0012 |

## Fitness functions

Automated checks that keep the architecture from eroding. A check is never weakened to make a
change pass (AGENTS.md rule 10).

| Invariant | Check | Where | State |
|---|---|---|---|
| Import boundaries (apps, frontend, domain purity, crypto, core ↛ ee) | dependency-cruiser | `pnpm depcruise`, CI | configured |
| License headers, enterprise licensor named | `pnpm license:check` | CI | configured |
| Security rules have tests | `pnpm sec:check`: every `[P0]` and `[P1]` ID has a test or a stated reason | `pnpm verify`, CI | configured |
| Committed migrations immutable, journal append-only | git diff + jq | CI | configured |
| Admin API has no breaking changes | OpenAPI diff against last release | CI (B1.20) | planned |
| Extension points honour their contract | contract test suites | `@vrata/testing` (B0.9) | planned |
| Supply chain | CodeQL, gitleaks, osv-scanner, zizmor, dependency review, Trivy | CI | configured |
| Coverage and mutation thresholds | Vitest coverage, Stryker on crypto and the password policy | CI | configured |
| Concurrency, roles and ACL on real services | `pnpm test:integration`, `pnpm test:system` | CI | configured |
| No unused code or dependencies | knip | `pnpm knip`, CI | configured |
| Performance budgets | k6 thresholds | CI nightly (B5.6) | planned |
| Upgrades work | upgrade test | CI (B5.7) | planned |

## Reference deployments

| Topology | Shape | For |
|---|---|---|
| Single host | `compose.prod.yaml`: one replica each, PostgreSQL + Valkey on the host, nightly encrypted backups | small companies, evaluation |
| HA (reference for the targets above) | Kubernetes (Helm, B5.4): idp ×3, login ×2, admin-api ×2, console ×2, worker ×2; managed PostgreSQL with a standby and WAL archiving; Valkey with a replica and Sentinel; Caddy or the cluster ingress at the edge | enterprises |
| Air-gapped | HA topology with images mirrored to a private registry, offline license file, no outbound egress except SMTP (needs an SMTP transport first, [ADR-0020](../adr/0020-email-through-resend.md)) | regulated industries |

## Non-goals (until customers prove otherwise)

- Multi-region active-active writes.
- Third-party runtime plugins (see ADR-0014; customisation goes through actions and webhooks).
- Running on serverless or edge platforms.
- A hosted SaaS offering run by the project (a business decision, not an architecture one).
