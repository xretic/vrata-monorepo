# ADR-0016: Versioning, compatibility and support policy

- **Status:** Proposed
- **Date:** 2026-12-07
- **Deciders:** Roma (red zone: `docs/adr/`)

## Context

Enterprises adopt an identity provider for years. Before they do, they ask: which interfaces
are stable, how long is a version supported, how do upgrades work without downtime, and how
much notice do we get before something breaks. These answers are cheap to design now and
expensive to retrofit: an admin API without a version prefix, configuration files without a
schema version or database migrations that require downtime are hard to fix after users
depend on them.

## Decision

### 1. Public contracts and how each is versioned

| Contract | Versioning | Compatibility rule within a version |
|---|---|---|
| OIDC / OAuth endpoints and discovery | by the standards | follow the specs; changes only to fix conformance |
| Admin API | URL major version: `/v1/…`; OpenAPI generated from Zod contracts in `@vrata/contracts` | additive only: new endpoints, new optional fields, new enum values documented as "may grow" |
| Account and interaction APIs | internal (used by our own `login` app), same release | none promised to third parties |
| Config-as-code files | `apiVersion: vrata.dev/v1alpha1` (→ `v1` at 1.0) and `kind` in every document | `vrata apply` accepts the current and previous `apiVersion` and converts |
| Webhook and event payloads | event `type` plus `version` (`user.created`, `version: 1`) | additive only; breaking change = new version, both delivered during the deprecation period |
| Extension points ([ADR-0014](0014-extension-points.md)) | `id@major` | additive only |
| Environment variables and CLI flags | documented in `.env.example` / `--help` | renamed variables keep the old name as a deprecated alias for one minor release, with a warning |
| Container images | tags `MAJOR.MINOR.PATCH`, `MAJOR.MINOR`, digests | — |
| Database schema | **not a public contract** | changed only through migrations; direct SQL access is unsupported |

### 2. Release versioning

- Semantic Versioning for the product as a whole (one version for all images, managed with
  Changesets).
- Before 1.0 (`0.x`): breaking changes are allowed in minor releases, always listed under
  "Breaking changes" in the release notes with migration steps.
- From 1.0: breaking changes to public contracts only in a new major release.

### 3. Deprecation

A public contract is removed only after: (1) a deprecation notice in the release notes,
(2) a runtime warning (log line plus a console notice for administrators), and (3) at least
**one minor release and six months** have passed. From 1.0, removal also needs a major
release.

### 4. Upgrades

- **Supported path:** directly from any of the previous two minor releases to the current one.
  Older versions upgrade step by step; the release notes list required intermediate versions.
- **Zero-downtime upgrades** (for HA deployments) use **expand → migrate → contract**: a
  release only adds compatible schema (new nullable columns, new tables, new indexes created
  `CONCURRENTLY`); code that stops using the old shape ships in the same release; dropping the
  old shape happens in a later release. Old and new app versions must both work against the
  expanded schema. Migrations that cannot follow this pattern are marked
  `-- vrata:requires-downtime` and called out in the release notes.
- CI runs an **upgrade test**: start the previous release with seeded data, run the new
  migrations while the old version still serves traffic, start the new version, run the e2e
  smoke suite (task B5.7; until then, a manual checklist per release).

### 5. Support windows

| Line | Who | Security fixes | Bug fixes |
|---|---|---|---|
| Latest minor | everyone | yes | yes |
| Previous minor | everyone (from 1.0) | yes | critical only |
| LTS (one per year, from 1.0) | enterprise subscription | 24 months | critical only |

Security fixes are released to everyone at the same time ([SECURITY.md](../../SECURITY.md));
an LTS line is an additional backport branch, not earlier access.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| **Explicit contract list + SemVer + expand/contract (chosen)** | predictable for enterprises, cheap to start now | discipline in every PR touching APIs or schema |
| Header-based API versioning (`Accept: application/vnd.vrata.v1+json`) | clean URLs | harder to test, cache and document; little benefit for an internal API |
| Calendar versioning (2027.1) | clear age | hides breaking changes; SemVer is expected for infrastructure |
| Downtime upgrades only | simplest migrations | unacceptable for HA identity deployments; retrofitting expand/contract later is painful |

## Consequences

- B1.20 serves the admin API under `/v1`, publishes OpenAPI, and adds `GET /v1/capabilities`.
  CI compares the OpenAPI document with the last release and fails on breaking changes (tool
  to be chosen in B1.20; a new dependency needs approval).
- The migrations policy in [data-model.md](../architecture/data-model.md#migrations-policy)
  already requires expand → migrate → contract; it gains the `-- vrata:requires-downtime`
  marker, and the `/db-migration` skill checks for it.
- B3.10 (config-as-code) starts with `apiVersion: vrata.dev/v1alpha1`.
- Event payloads are versioned from the first event ([ADR-0017](0017-domain-events-outbox.md)).
- New tasks: B5.7 upgrade test in CI, B5.8 LTS branch and backport process.
- Revisit at 1.0, when support windows become binding.
