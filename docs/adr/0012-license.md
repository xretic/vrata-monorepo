# ADR-0012: License the core under Apache-2.0, enterprise features under a separate license

- **Status:** Accepted
- **Date:** 2026-12-07
- **Deciders:** maintainers (Roma must confirm in review: `docs/adr/` is red zone)

## Context

The business plan has two stages:

1. **Adoption.** Release Vrata as an open-source product and get it widely used: self-hosters,
   startups, companies replacing Keycloak, contributors.
2. **Revenue.** Later sell enterprise subscriptions: enterprise-only features, support with an
   SLA, long-term-support releases.

The license decides how well stage 1 works and what stage 2 can sell. It is hard to change once
outside contributions arrive. Forces:

- Our main competitor for adoption, Keycloak, is Apache-2.0. Many company legal departments
  allow permissive licenses by default and forbid AGPL, which would slow stage 1.
- An identity provider is infrastructure that companies modify (themes, hooks) and embed; a
  copyleft license makes their legal review longer.
- A cloud vendor could host the open-source core without contributing back. For a young
  project this is a smaller risk than nobody adopting it.
- Stage 2 needs code that is not open source, and the legal right to sell it, without asking
  every contributor for permission.

## Decision

**Open core with a permissive core.**

1. **Core: Apache-2.0.** Everything outside `ee/` directories: apps, packages, SDKs, docs,
   infrastructure. Full license text in [`LICENSE`](../../LICENSE), attribution in
   [`NOTICE`](../../NOTICE).
2. **Enterprise: Vrata Enterprise License** ([`ee/LICENSE`](../../ee/LICENSE)), a
   source-available commercial license: free to read, audit, develop and test; production use
   requires a paid subscription. It applies only to `ee/` directories and files marked
   `LicenseRef-Vrata-Enterprise`.
3. **Contributions: inbound = outbound under Apache-2.0, with the DCO** (`git commit -s`,
   text in [`DCO`](../../DCO)). No CLA: Apache-2.0 already lets the project combine
   contributions with enterprise code, so a CLA would only add friction.
4. **Every source file carries an SPDX header**: `SPDX-License-Identifier: Apache-2.0` in the
   core, `SPDX-License-Identifier: LicenseRef-Vrata-Enterprise` in `ee/`. Checked by
   `pnpm license:check` as part of `pnpm verify`.
5. **The name is protected separately** by a trademark policy
   ([`TRADEMARKS.md`](../../TRADEMARKS.md)). Forks are welcome under another name; this is our
   main protection against confusing clones and malicious "official" builds.
6. **Promises to users**, recorded in the [licensing policy](../legal/licensing.md) and binding
   on future decisions:
   - security fixes and security protections are never enterprise-only;
   - features released under Apache-2.0 are never moved into `ee/`;
   - a missing or expired enterprise license never prevents end users from signing in;
   - the core never requires telemetry or a network call home.

Which features become enterprise is decided per feature, with its own ADR, using the criteria
in the licensing policy.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| **Apache-2.0 core + `ee/` (chosen)** | Same license as Keycloak and Ory, no legal friction, patent grant, DCO is enough | Cloud vendors may host the core; the moat is the enterprise features, the brand and execution speed |
| AGPL-3.0 core + `ee/` + CLA (Zitadel, Cal.com) | Clones that run it as a service must publish changes; a commercial license for the core can be sold too | Many companies forbid AGPL, which slows adoption; a CLA is required, which scares contributors away |
| MPL-2.0 core + `ee/` (Logto) | File-level copyleft, modifications of our files stay open | Less familiar to legal teams; protects little that matters for a hosted business |
| BSL / FSL / Elastic (source-available core) | Strong protection against competing hosted offers | Not open source (OSI); contradicts stage 1, the community and distributions avoid it |
| Apache-2.0 only, no `ee/`, sell support | Simplest, maximum trust | Support-only revenue scales poorly for a small team |

## Consequences

- Easier: adoption by companies, packaging by Linux distributions and cloud marketplaces,
  contributions (DCO only), reuse of our SDKs anywhere.
- Harder: we cannot stop a third party from offering the core as a hosted service. If that
  becomes a real threat, **future** versions of the core can be relicensed (for example to
  AGPL-3.0, which accepts Apache-2.0 code); releases already published stay Apache-2.0. That
  would need a new ADR.
- Architecture: the core must expose extension points so enterprise features plug in without
  the core importing `ee/`. dependency-cruiser enforces the direction (`core-no-ee`).
- Dependencies must be compatible with distributing the core under Apache-2.0: strong
  copyleft (GPL, AGPL) and source-available licenses are denied in CI; see
  [supply chain](../security/supply-chain.md#licenses).
- Before the first enterprise code is published: a lawyer reviews `ee/LICENSE`, the licensing
  policy and the trademark policy; the legal entity that sells subscriptions is named in
  `NOTICE`; the final product name is checked for trademark conflicts.
- Releases must ship a `THIRD-PARTY-NOTICES` file generated from the dependency tree
  (release task, Phase 5).
- Revisit if: adoption stalls because of the enterprise split, a hosted clone takes
  significant market share, or a lawyer advises a different structure.

> Not legal advice. The structure follows common open-core practice (GitLab, Authentik,
> PostHog); a lawyer must review it before the first sale.
